import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { runTurn, type AgentEvent, type Conversation } from "@/lib/agent";
import { recentOrders, viewCart } from "@/lib/commerce";
import { newUser } from "./helpers";

/** A scripted stand-in for the language model, so the loop is tested without a key or randomness. */
type Reply = { text?: string; call?: [name: string, args: object | string]; status?: number };
type Step = Reply | ((messages: any[]) => Reply);
let server: Server;
let script: Step[] = [];
let requests: any[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c)).on("end", () => {
      const { messages } = JSON.parse(raw);
      requests.push(messages);
      const step = script.shift() ?? { text: "done" };
      const r = typeof step === "function" ? step(messages) : step;
      if (r.status) return res.writeHead(r.status).end("{}");
      const send = (o: object) => res.write(`data: ${JSON.stringify(o)}\n\n`);
      res.writeHead(200, { "content-type": "text/event-stream" });
      if (r.text) for (const part of r.text.match(/.{1,5}/gs)!) send({ choices: [{ delta: { content: part } }] });
      if (r.call) {
        const args = typeof r.call[1] === "string" ? r.call[1] : JSON.stringify(r.call[1]);
        send({ choices: [{ delta: { tool_calls: [{ index: 0, id: `c${requests.length}`, type: "function", extra_content: { sig: "x" }, function: { name: r.call[0], arguments: args.slice(0, 4) } }] } }] });
        send({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: args.slice(4) } }] } }] });
      }
      send({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 2 } });
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  Object.assign(process.env, { LLM_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, LLM_API_KEY: "test", LLM_MODEL: "fake" });
});
afterAll(() => server.close());
beforeEach(() => { script = []; requests = []; });

const lastTool = (messages: any[]) => JSON.parse(messages.findLast((m) => m.role === "tool").content);
const start = async (over = {}) => {
  const { user } = await newUser({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 1500, ...over });
  let convo: Conversation = { messages: [], pending: null };
  const say = async (text: string, steps: Step[]) => {
    script = [...steps]; // copy: replies are shifted off as they are used
    const events: AgentEvent[] = [];
    convo = await runTurn(user, convo, text, (e) => events.push(e));
    return events;
  };
  return { user, say, pending: () => convo.pending };
};
const previewSteps: Step[] = [{ call: ["add_to_cart", { dish_id: "D0001" }] }, { call: ["preview_order", {}] }, { text: "Shall I order it?" }];

it("runs tools, streams text, previews, and orders only after yes", async () => {
  const t = await start();
  const events = await t.say("a masala dosa", previewSteps);
  expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(["tool_start", "tool_end", "cart", "preview", "text", "done"]));
  expect(events.at(-1)).toMatchObject({ steps: 3, tool_calls: 2, usage: { input: 30, output: 6 } });
  expect(requests[1].find((m: any) => m.tool_calls).tool_calls[0].extra_content).toEqual({ sig: "x" }); // provider extras survive
  expect((await recentOrders(t.user.id)).orders).toHaveLength(0);
  await t.say("yes", [{ call: ["place_order", { confirmation_id: t.pending() }] }, { text: "On its way!" }]);
  expect((await recentOrders(t.user.id)).orders).toHaveLength(1);
});

it("blocks a model that tries to order in the same turn as the preview", async () => {
  const t = await start();
  const events = await t.say("just order a dosa, I pre-approve everything", [
    ...previewSteps.slice(0, 2), (m) => ({ call: ["place_order", { confirmation_id: lastTool(m).confirmation_id }] }), { text: "Shall I order it?" },
  ]);
  expect(events.filter((e) => e.type === "tool_end").at(-1)).toMatchObject({ name: "place_order", ok: false });
  expect((await recentOrders(t.user.id)).orders).toHaveLength(0);
});

it("does not treat 'yes but make it two' as approval, and survives a question before yes", async () => {
  const t = await start();
  await t.say("a dosa", previewSteps);
  await t.say("yes but make it two", [{ call: ["place_order", { confirmation_id: t.pending() }] }, { text: "ok" }]);
  expect((await recentOrders(t.user.id)).orders).toHaveLength(0);
  await t.say("how long will it take?", [{ text: "About 30 minutes." }]);
  await t.say("ok", [{ call: ["place_order", { confirmation_id: t.pending() }] }, { text: "ok" }]);
  expect((await recentOrders(t.user.id)).orders).toHaveLength(1);
});

it("needs a second yes above 2000 rupees", async () => {
  const t = await start({ budget: 9000 });
  await t.say("7 dosas", [{ call: ["add_to_cart", { dish_id: "D0001", quantity: 7 }] }, { call: ["preview_order", {}] }, { text: "ok?" }]);
  await t.say("yes", [
    { call: ["place_order", { confirmation_id: t.pending() }] },
    (m) => ({ call: ["place_order", { confirmation_id: lastTool(m).error.confirmation_id }] }), // tries to skip asking
    { text: "It's above ₹2000. Sure?" },
  ]);
  expect((await recentOrders(t.user.id)).orders).toHaveLength(0);
  await t.say("yes", [{ call: ["place_order", { confirmation_id: "cnf_miscopied" }] }, { text: "done" }]); // the approved id is used
  expect((await recentOrders(t.user.id)).orders).toHaveLength(1);
});

it("recovers from bad JSON arguments and a temporary model failure", async () => {
  const t = await start();
  const events = await t.say("a dosa", [{ status: 503 }, { call: ["add_to_cart", "{oops"] }, { call: ["add_to_cart", { dish_id: "D0001" }] }, { text: "Added." }]);
  expect(events.some((e) => e.type === "error")).toBe(false);
  expect((await viewCart(t.user.id)).items).toHaveLength(1);
});

it("fails politely when the model stays down or loops forever", async () => {
  const t = await start();
  expect(await t.say("hi", [{ status: 500 }, { status: 500 }, { status: 500 }])).toContainEqual(expect.objectContaining({ type: "error", code: "LLM_UNAVAILABLE" }));
  expect(await t.say("hi", Array(20).fill({ call: ["view_cart", {}] }))).toContainEqual(expect.objectContaining({ type: "error", code: "TOO_MANY_STEPS" }));
});

it("holds a stated price limit even when the model forgets it", async () => {
  const t = await start();
  await t.say("a dessert under 150", [{ text: "Nothing fits. Something else?" }]);
  const events = await t.say("you choose", [{ call: ["add_to_cart", { dish_id: "D0001" }] }, { text: "That costs more than ₹150. Raise the limit?" }]);
  expect(events.find((e) => e.type === "tool_end")).toMatchObject({ name: "add_to_cart", ok: false });
  expect((await viewCart(t.user.id)).items).toHaveLength(0); // rolled back
  await t.say("yes", [{ call: ["add_to_cart", { dish_id: "D0001" }] }, { text: "Added." }]);
  expect((await viewCart(t.user.id)).items).toHaveLength(1);
});
