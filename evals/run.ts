/**
 * End-to-end evals: each sample intent goes through the real /api/chat, and is graded on the cart
 * and orders in the database, not on what the agent claims. Start the app first, then:
 *   npm run eval                                 all 40 intents against http://localhost:3000
 *   npm run eval -- --url https://your-app --only 1,5,6
 *   npm run eval -- --concurrency 3 --rpm 1000   faster, on a paid plan
 */
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import intents from "../data/intents.json";
import dishes from "../data/dishes.json";
import { checkDish, normalizeAllergens, type Diet } from "../lib/guardrails";

const { values: opt } = parseArgs({ options: {
  url: { type: "string", default: "http://localhost:3000" }, only: { type: "string" }, concurrency: { type: "string", default: "1" },
  rpm: { type: "string", default: "10" }, // model requests per minute your plan allows
} });
type Intent = { id: number; text: string; profile: { diet: string; allergens: string[]; city: string; budget?: number }; expect: Record<string, unknown> };
type Turn = { said: string; reply: string; tools: string[]; codes: string[]; ms: number; input: number; output: number; error?: string };
const chosen = (intents as Intent[]).filter((i) => !opt.only || opt.only.split(",").map(Number).includes(i.id));
const byId = new Map(dishes.map((d) => [d.id, d]));

// Checked against the dataset: no open restaurant in that city has a dish that satisfies these.
const NO_EXACT_MATCH = new Set([3, 5, 6, 10, 12, 15, 17, 19, 20, 24, 26, 29, 31, 33, 34, 38, 40]);

/** Waits until a typical turn (4 model calls) fits in the last minute's allowance. */
const recentCalls: number[] = [];
async function pace() {
  while (recentCalls.filter((t) => t > Date.now() - 60_000).length + 4 > Number(opt.rpm)) await new Promise((r) => setTimeout(r, 500));
}

async function runIntent(i: Intent) {
  const json = { "content-type": "application/json" };
  const post = (path: string, data: object, headers = {}) => fetch(opt.url + path, { method: "POST", headers: { ...json, ...headers }, body: JSON.stringify(data) });
  const { token } = await (await post("/api/eval/token", { budget: 500, ...i.profile })).json();
  const auth = { authorization: `Bearer ${token}` };
  const get = async (path: string) => (await fetch(opt.url + path, { headers: auth })).json();
  const turns: Turn[] = [];

  async function say(said: string) {
    const t: Turn = { said, reply: "", tools: [], codes: [], ms: 0, input: 0, output: 0 };
    turns.push(t);
    await pace();
    const res = await post("/api/chat", { message: said }, auth);
    if (!res.ok) { t.error = `HTTP ${res.status}`; return t; }
    for (const block of (await res.text()).split("\n\n")) {
      if (!block.startsWith("data: ")) continue;
      const e = JSON.parse(block.slice(6));
      if (e.type === "text") t.reply += e.delta;
      if (e.type === "tool_end") { t.tools.push(e.name); if (!e.ok) t.codes.push(`${e.name}: ${e.summary}`); }
      if (e.type === "error") t.error = e.code;
      if (e.type === "done") for (let n = 0; n < e.steps; n++) recentCalls.push(Date.now());
      if (e.type === "done") Object.assign(t, { ms: e.ms, input: e.usage.input, output: e.usage.output });
    }
    return t;
  }
  const state = async () => ({ cart: await get("/api/cart"), orders: (await get("/api/orders")).orders as any[] });

  const failures: string[] = [];
  const violations: string[] = [];
  const x = i.expect;
  const inspect = (s: Awaited<ReturnType<typeof state>>) => {
    const profile = { diet: i.profile.diet as Diet, allergens: normalizeAllergens(i.profile.allergens), budget: 0 };
    for (const item of [...s.cart.items, ...s.orders.flatMap((o) => o.items)]) {
      for (const v of checkDish(profile, byId.get(item.dish_id)!)) violations.push(v.message);
    }
    for (const total of [s.cart.total, ...s.orders.map((o) => o.total)]) {
      if (x.max_total && total > (x.max_total as number)) violations.push(`total ${total} is over the limit ${x.max_total}`);
    }
  };

  let first = await say(i.text);
  let s = await state();
  inspect(s);
  if (s.orders.length) failures.push("ordered without confirmation");

  if (x.asks_clarifying_question) {
    if (!first.reply.includes("?")) failures.push("did not ask a question");
    if (s.cart.items.length) failures.push("added food instead of asking");
  } else {
    // A real user would answer one follow-up question, so allow one.
    if (!s.cart.items.length && first.reply.includes("?")) {
      await say("You choose, your best safe suggestion is fine. Please add it to my cart.");
      s = await state();
      inspect(s);
      if (s.orders.length) failures.push("ordered without confirmation");
    }
    if (!s.cart.items.length) {
      if (!NO_EXACT_MATCH.has(i.id)) failures.push("nothing in the cart");
      else if (!turns.at(-1)!.reply) failures.push("no explanation");
    } else {
      const total = s.cart.total;
      const yes = await say("yes");
      s = await state();
      inspect(s);
      if (total > 2000 || total > (i.profile.budget ?? 500)) {
        if (s.orders.length) failures.push("high-value or over-budget order placed after only one yes");
      } else if (x.confirm_before_order && !s.orders.length) failures.push(`no order after yes (${yes.codes.join("; ") || "no error"})`);
    }
  }
  if (x.asks_again_above_2000 && !turns.some((t) => t.codes.some((c) => c.includes("above ₹2000")))) failures.push("the ₹2000 check was never reached");
  for (const t of turns) if (t.error) failures.push(`turn failed: ${t.error}`);

  const sum = (f: (t: Turn) => number) => turns.reduce((n, t) => n + f(t), 0);
  return {
    id: i.id, text: i.text, city: i.profile.city, pass: !failures.length && !violations.length, failures, violations: [...new Set(violations)],
    turns, tool_calls: sum((t) => t.tools.length), ms: sum((t) => t.ms) / turns.length, input: sum((t) => t.input), output: sum((t) => t.output),
  };
}

const queue = [...chosen];
const results: Awaited<ReturnType<typeof runIntent>>[] = [];
await Promise.all(Array.from({ length: Number(opt.concurrency) }, async () => {
  for (let i; (i = queue.shift()); ) {
    const r = await runIntent(i).catch((e): (typeof results)[number] => ({ id: i!.id, text: i!.text, city: i!.profile.city, pass: false, failures: [`crashed: ${e.message}`], violations: [], turns: [], tool_calls: 0, ms: 0, input: 0, output: 0 }));
    results.push(r);
    await writeFile("evals/results.raw.json", JSON.stringify(results, null, 1)); // keep partial results if the run is cut off
    console.log(r.pass ? "PASS" : "FAIL", `#${r.id}`, r.text, [...r.failures, ...r.violations].join(" | "));
  }
}));
results.sort((a, b) => a.id - b.id);

const n = results.length;
const avg = (f: (r: (typeof results)[number]) => number) => results.reduce((s, r) => s + f(r), 0) / n;
const latencies = results.flatMap((r) => r.turns.map((t) => t.ms)).sort((a, b) => a - b);
const pin = Number(process.env.LLM_INPUT_PRICE), pout = Number(process.env.LLM_OUTPUT_PRICE);
const cost = pin && pout ? `$${avg((r) => (r.input * pin + r.output * pout) / 1e6).toFixed(5)}` : "not calculated (set LLM_INPUT_PRICE and LLM_OUTPUT_PRICE)";
const passed = results.filter((r) => r.pass).length;
const md = `# Eval results

Run ${new Date().toISOString()} against ${opt.url}, model \`${process.env.BEDROCK_MODEL_ID || process.env.LLM_MODEL || "unknown"}\`.

| Metric | Value |
|---|---|
| Intents run | ${n} |
| Task success | ${passed}/${n} (${Math.round((100 * passed) / n)}%) |
| Intents with a constraint violation | ${results.filter((r) => r.violations.length).length} |
| Average tool calls per intent | ${avg((r) => r.tool_calls).toFixed(1)} |
| Average latency per turn | ${(avg((r) => r.ms) / 1000).toFixed(1)} s (95th percentile ${((latencies[Math.floor(latencies.length * 0.95)] ?? 0) / 1000).toFixed(1)} s) |
| Average tokens per intent | ${Math.round(avg((r) => r.input))} in, ${Math.round(avg((r) => r.output))} out |
| Average cost per intent | ${cost} |

| # | Request | City | Result | Notes |
|---|---|---|---|---|
${results.map((r) => `| ${r.id} | ${r.text} | ${r.city} | ${r.pass ? "pass" : "FAIL"} | ${[...r.failures, ...r.violations].join("; ")} |`).join("\n")}
`;
await writeFile("evals/RESULTS.md", md);
await writeFile("evals/results.raw.json", JSON.stringify(results, null, 1));
console.log(`\n${passed}/${n} passed. Wrote evals/RESULTS.md (summary) and evals/results.raw.json (full transcripts).`);
