# Twiggy Genie

Order food by saying what you want, from Twiggy's own chat or from any assistant that speaks MCP. Built for India AI Open, Round 2 (AI Engineer, Build).

- **Commerce API**: restaurants, menus, carts, orders and an order simulator, seeded from the supplied dataset.
- **MCP server** at `/mcp`: Streamable HTTP, one bearer token per user.
- **Genie**: a web chat agent that uses the same MCP tools, with a visible tool trace, live cart and live order tracking.

Live: https://twiggy-genie-w7zo6q.amplify.app

See [ARCHITECTURE.md](ARCHITECTURE.md) for the design and trade-offs.

## Run it

Needs Node 22 or later. With no `DATABASE_URL`, the app uses an embedded Postgres in `.data/` and seeds itself.

```bash
npm install
cp .env.example .env.local   # add a model for the chat
npm run dev                  # http://localhost:3000
```

Everything except the chat works without a model key.

| Command | What it does |
|---|---|
| `npm test` | Rules, MCP server and agent loop tests (no key or network needed) |
| `npm run smoke -- <url>` | Checks a running deployment with the official MCP client |
| `npm run eval -- --url <url>` | Runs the sample intents end to end and writes `evals/RESULTS.md` |
| `npm run db:setup` | Applies `migrations/` to `DATABASE_URL`, or to the local database |

### Deploy (AWS Amplify)

Hosting, Postgres and sign-in all run on Amplify. The chat model is Gemini 3.5 Flash-Lite. The app can also use Claude on Amazon Bedrock, but AWS had not enabled Bedrock on our new account at submission time, so that path has only been unit tested. `amplify.jsonc` describes the build, database and sign-in, and each deployment applies `migrations/`.

```bash
aws login
aws amplifygen3 deploy                     # preview; creates the app and database
aws amplifygen3 var set LLM_BASE_URL <url> --app twiggy-genie --env preview --env production
aws amplifygen3 var set LLM_MODEL <model> --app twiggy-genie --env preview --env production
aws amplifygen3 var set LLM_API_KEY --secret --app twiggy-genie --env preview --env production
aws amplifygen3 deploy --env production
```

If Gemini fails or runs out of its free quota, other Gemini models take over (`LLM_FALLBACK_MODELS`), because Google counts free limits per model. A backup can also be on another provider, such as Groq.

The model key is the only secret: the app reaches the database with its AWS role. To use Bedrock instead, run `aws amplifygen3 integration connect bedrock`, which takes priority over the `LLM_*` variables. The app also runs on other hosts with `DATABASE_URL` and the `LLM_*` variables.

`npm audit` reports one high-severity advisory, GHSA-q747-mqgr-4gh7, through Amplify's own client library. It concerns phone-number sign-in, which this app does not enable, and has no fixed release yet.

## Get a test token

```bash
curl -X POST http://localhost:3000/api/eval/token -H "content-type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

This creates a new user and returns `{"token": "..."}`. Diets are `veg`, `jain`, `eggetarian` and `nonveg`. Signed-in users can create a personal token under **Profile and settings**.

## Connect an MCP client

URL `<app>/mcp`, transport Streamable HTTP, header `Authorization: Bearer <token>`. For Cursor:

```json
{ "mcpServers": { "twiggy": { "url": "http://localhost:3000/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
```

Tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`, plus three extras: `update_cart_item`, `get_recent_orders` and `suggest_dishes`.

Checked on the live preview with Claude Code as the client: it connected, searched, filled the cart and previewed an order.

## Test logins

There are no shared logins. Sign up with any email (it is not verified), or use the token endpoint above.

## Feature status

| Requirement | Status |
|---|---|
| M1 Auth and profile | Built |
| M2 Commerce API and simulator | Built |
| M3 MCP server | Built |
| M4 Genie agent | Built |
| M5 Guardrails in code | Built |
| M6 Evals | Built; see Eval results |
| G1 Streaming and tool trace | Built |
| G2 Past orders ("my usual") | Built, using order history |
| G3 Live tracking (SSE) | Built |
| Extra: ordering without the AI | Built. Users can browse and search menus, check out, and repeat a past order even when the model is unavailable. The same rules apply, including the second yes |
| Extra: installable app and health check | Built. Install it from the browser menu. `/api/health` answers 200 only when the database is reachable |
| Bonus: voice in and out | Built, in browsers with speech recognition such as Chrome |
| Bonus: Hinglish | Built, including "haan ji" as a yes and limits such as "150 ke andar" |
| Bonus: group orders | Built. **Order with friends** makes a link; friends add dishes without an account, and only the host can order |
| Bonus: time and weather suggestions | Built, on the start screen and as the `suggest_dishes` tool. Weather comes from [Open-Meteo](https://open-meteo.com/) |

## Eval results

Model: Gemini 3.5 Flash-Lite, app running locally. Results are graded on the cart and orders in the database, not on what Genie says.

Full run of all 40 intents, first version:

| Metric | Value |
|---|---|
| Task success | 38 of 40 (95%) |
| Intents with a constraint violation | 2 (both price limits; no allergen or diet violations) |
| Average tool calls per intent | 4.8 |
| Average latency per turn | 5.9 s (95th percentile 14.8 s) |
| Average tokens per intent | 23,393 in, 218 out |
| Average cost per intent | $0.0076 at paid prices (the app runs on the free tier) |

To reproduce it: `npm run eval -- --url <url>`. All runs, including the retests after each fix:

| Run | Result |
|---|---|
| All 40 intents, first version | 38 passed (95%), 2 broke a price limit. Details: [evals/RESULTS-run1-gemini.md](evals/RESULTS-run1-gemini.md) |
| Stricter prompt, 6 intents | 5 passed. One of the two failures remained |
| Limit enforced in the cart, 4 intents including both failures | 4 passed |
| Backup model alone (Gemini 3.1 Flash-Lite), 8 intents | 7 passed, no safety or price violations. Details: [evals/RESULTS-backup-model.md](evals/RESULTS-backup-model.md) |

Both failures were "a dessert under 150" in cities with no match. Told "you choose", the model forgot the limit and ordered a ₹272 dish. The cart now enforces the limit in code. The backup model's failure was "10 paneer biryanis" in a city with none: told "you choose", it added one portion of another dish instead of ten. The full set of 40 has not been rerun since the cart fix, because of the model's free daily quota.

## Known limits

- The dataset has no fish or sesame tag. For allergens without a tag we can only check dish names, and the order preview says so.
- Users pick a delivery area from a list, because there is no geocoder. Travel time is an estimate from distance.
- `is_open` decides whether a restaurant takes orders, as the dataset README says. `open_hours` is shown but not enforced.
- Prices are dish prices only: no delivery fee or tax.
- The simulator runs about 20 times faster than real time.

## AI usage log

Built with Claude Code (Claude Opus 5.6) on 27 December 2026.

**What the AI did**
- Read the brief and dataset, then wrote the code, tests and docs.
- Ran the tests and evals, read the failed transcripts and wrote the fixes.
- Deployed the app and checked it on the live site.

**What I decided**
- Next.js, and AWS Amplify for hosting, database and sign-in.
- [Astryx](https://github.com/meta/astryx), Meta's open source design system (MIT), for buttons, cards, banners, badges, loading placeholders and order steps.
- Gemini for the live chat, after AWS blocked Bedrock on my new account.
- Running all 40 intents instead of the required 25, and fixing what failed.
- Checking the project against the marking table, and adding the missing bonus features.

**Where the AI was wrong, and what changed**
- The model forgot a stated price limit. A stricter prompt was not enough, so the cart now enforces it.
- Genie said a new order was already delivered, because the tracking data listed future steps without marking them. Each step now says whether it is done.
- One retest ran against an old copy of the app by mistake. It was thrown out and run again.
