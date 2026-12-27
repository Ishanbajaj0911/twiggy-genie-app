# Architecture

```mermaid
flowchart LR
  B[Browser: chat, cart, tracking] -->|SSE /api/chat| A[Genie agent loop]
  B -->|JSON /api/*| C
  X[Claude, Cursor, MCP Inspector] -->|Streamable HTTP + bearer token| M[MCP server /mcp]
  A -->|MCP client, in process| T[Twiggy MCP tools]
  M --> T
  A <-->|tool calling| L[Gemini, or Claude on Amazon Bedrock]
  T --> C[Commerce service + guardrails]
  C --> D[(Amplify Postgres)]
  B -->|sign up, log in| U[Amplify Auth]
```

It is one Next.js app. The REST API, the MCP server and the agent all end up in `lib/commerce.ts`, so the rules exist once and no path skips them.

| File | Job |
|---|---|
| `lib/guardrails.ts` | Diet, allergen and spending rules as pure functions |
| `lib/commerce.ts` | Search, cart, preview, order, track, cancel |
| `lib/mcp-server.ts` | MCP tools with input and output schemas |
| `lib/agent.ts` | Agent loop, system prompt, approval gate |
| `lib/llm.ts`, `lib/bedrock.ts` | Streaming model client with timeouts and retries |
| `lib/group.ts`, `lib/suggest.ts` | Group orders; time and weather suggestions |
| `lib/spend-limit.ts` | Reads a stated price limit from the user's words |
| `lib/amplify-auth.ts` | Sign-up and password checks through Amplify Auth |
| `lib/order-status.ts` | Order simulator |
| `migrations/` | Tables and dataset, applied by Amplify and locally |

## Data model

`users` 1—n `tokens`; `users` 1—1 `carts` 1—n `cart_items`; `users` 1—n `confirmations`; `users` 1—n `orders` 1—n `order_items`; `restaurants` 1—n `dishes`; `users` 1—1 `conversations`.

Order items copy the dish name and price, so later menu changes don't rewrite history. Our tokens are stored only as SHA-256 hashes.

**Price limits.** `lib/spend-limit.ts` reads a limit such as "under 150" from the user's own words, and the agent passes it to the cart tools as `max_total`. The cart rolls back any change that would exceed it. The first eval run showed why this is in code: told "you choose", the model forgot a ₹150 limit and ordered a ₹272 dish. A stricter prompt fixed one of the two failing cases, not both.

**Group orders.** The link holds a random secret, stored only as a hash, that lasts 3 hours or until the order is placed. It allows viewing the menu and adding dishes, nothing else. Additions use the host's normal cart rules, so the host's allergies still apply, but friends never see them. Because the cart changed, any preview the host already approved stops being valid.

**Suggestions.** `lib/suggest.ts` maps the time in India and the city's weather to dish names, then runs the normal search, so every idea is available, safe and within budget. If the weather service is down, it uses the time alone. Only the city centre's coordinates leave our server.

**Model fallback.** `lib/llm.ts` tries Gemini 3.5 Flash-Lite first, then the backup models. A model that fails rests for a while, so the next call goes straight to one that works. The main model rests longer than a whole turn, because Gemini rejects a turn that contains another provider's tool calls. The guardrails are in the tools, so they hold whichever model answers.

**Accounts.** Amplify Auth stores accounts and checks passwords. After it accepts a login, we issue our own session token. MCP clients and the `/api/eval/token` contract need bearer tokens for users who never log in, so one token system covers both. Local development has no Amplify Auth and uses scrypt hashes instead.

**Amplify's data API** is open to anyone with the public key, so our tables grant it nothing and have row-level security on with no policies.

## Ordering is a two-step protocol

1. `preview_order` checks the cart and creates a random confirmation id. It lasts 10 minutes and is tied to the user and to a hash of the dishes, quantities, prices and address.
2. `place_order` takes that id. In one transaction, with the cart row locked, it checks that the id exists, belongs to this user, is unused and unexpired, and that the cart still matches. It then runs the guardrails again and creates the order.

**Why the id lives in code.** A prompt that says "always confirm" is a request, and a model can be talked out of it. The database can't be. A changed cart, a double click or a made-up id fails whichever assistant is calling.

**Above ₹2,000, or above the user's budget**, the first `place_order` fails with `SECOND_CONFIRMATION_REQUIRED` and a new id, so the user is asked again.

**What an id can't prove** is that a person said yes: an outside MCP client could call both tools in a row. We don't control that client. In Genie we do, so the agent loop adds a gate: `place_order` is refused unless the id came from an earlier turn and the user's latest message is a clear yes. "Yes but make it two" does not count.

## Guardrails

- **Diet and allergens** are checked at search, add to cart, preview and placement, against the profile as it is in the database at that moment.
- **Prompt injection.** Eight restaurants have instructions hidden in their descriptions. Instead of trying to detect these, we never return descriptions from any API or tool, so the text can't reach a model. The text is stored as `description_untrusted`.
- **No tool accepts an address or a user id.** Both come from the token's owner, so an injected "change the address" has nothing to act on.

## Agent loop

The loop is hand-written: call the model, run its tool calls in order, append the results, repeat until it replies without a tool call. This keeps the approval gate, retries and trace in plain sight.

- **Ask or act.** If the request names something searchable (a dish, cuisine, meal, diet or limit), act and show a preview. If not, ask one question. Acting is safe because nothing is bought without a yes.
- **Limits.** 10 steps and 52 seconds per turn; 30 seconds per model call.
- **Failures.** Rate limits, server errors and timeouts are retried up to three times with backoff, but only before any text has been shown. Tool errors go back to the model as data so it can recover. If the model stays down, the user gets a clear message and keeps their cart.

## Trade-offs

| Choice | Why | Cost |
|---|---|---|
| Status computed from elapsed time | No background worker, which serverless hosts lack; every reader agrees | Can't model random delays |
| Stateless MCP, new server per request | Any serverless instance can answer | No server-initiated messages |
| Agent calls MCP tools in process | Same schemas and errors as outside clients, without a network hop | Doesn't exercise HTTP; the smoke script does |
| Search filters in memory per city | 500 dishes per city, and one shared copy of the safety rules | Would move into SQL for a large catalogue |
| Embedded Postgres locally | Same SQL files as production, no setup | Single process |
| Amplify database on the free plan | One account, no password to manage | Sleeps after 5 minutes idle, and pauses after 7 days without activity |
| Live tracking polls the database every 2 s | Simple and works on serverless | Extra reads per open tab |

## Tests

`npm test` runs three groups: the pure rules; the MCP server through the official client; and the agent loop against a scripted model that misbehaves on purpose, for example by trying to order without approval. Answer quality with a real model is measured by `npm run eval`.
