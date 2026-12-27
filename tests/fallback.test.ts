import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Message } from "@/lib/llm";

type Call = { model: string; messages: any[]; key: string };
let calls: Call[] = [];
let fail: Record<string, number> = {};

beforeEach(() => {
  calls = []; fail = {};
  vi.resetModules(); // forget which models are resting
  const env = { LLM_BASE_URL: "https://main.test", LLM_API_KEY: "main-key", LLM_MODEL: "main", LLM_FALLBACK_BASE_URL: "https://backup.test", LLM_FALLBACK_API_KEY: "backup-key", LLM_FALLBACK_MODELS: "b1, b2" };
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  vi.stubGlobal("fetch", async (_url: string, init: { signal: AbortSignal; body: string; headers: Record<string, string> }) => {
    const { model, messages } = JSON.parse(init.body);
    calls.push({ model, messages, key: init.headers.authorization });
    if (fail[model] === 0) return new Promise((_, no) => init.signal.addEventListener("abort", () => no(init.signal.reason))); // hangs
    if (fail[model]) return new Response("{}", { status: fail[model] });
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: `from ${model}` } }] })}\n\ndata: [DONE]\n\n`);
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const ask = async (messages: Message[] = [{ role: "user", content: "hi" }]) =>
  (await (await import("@/lib/llm")).chat({ messages, tools: [], signal: AbortSignal.timeout(18_000), onText: () => {} })).message.content;

it("uses only the main model while it works", async () => {
  expect(await ask()).toBe("from main");
  expect(calls.map((c) => c.model)).toEqual(["main"]);
});

it("moves to a backup when the main model is out of quota, and stays there for the turn", async () => {
  fail = { main: 429 };
  const history: Message[] = [
    { role: "user", content: "hi" },
    { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "view_cart", arguments: "{}" }, extra_content: { sig: "x" } }] },
    { role: "tool", tool_call_id: "c1", content: "{}" },
  ];
  expect(await ask(history)).toBe("from b1");
  fail = {}; // even if the main model recovers, the same turn must not switch back
  expect(await ask(history)).toBe("from b1");
  expect(calls.map((c) => c.model)).toEqual(["main", "b1", "b1"]);
  expect(calls[1].key).toBe("Bearer backup-key"); // each key goes only to its own provider
  expect(calls[1].messages[1].tool_calls[0]).toEqual({ id: "c1", type: "function", function: { name: "view_cart", arguments: "{}" } });
});

it("uses the main account for backups when no other provider is named, and keeps its extras", async () => {
  vi.stubEnv("LLM_FALLBACK_BASE_URL", "");
  vi.stubEnv("LLM_FALLBACK_API_KEY", "");
  fail = { main: 429 };
  const call = { id: "c1", type: "function" as const, function: { name: "view_cart", arguments: "{}" }, extra_content: { sig: "x" } };
  expect(await ask([{ role: "user", content: "hi" }, { role: "assistant", content: null, tool_calls: [call] }, { role: "tool", tool_call_id: "c1", content: "{}" }])).toBe("from b1");
  expect(calls[1].key).toBe("Bearer main-key");
  expect(calls[1].messages[1].tool_calls[0].extra_content).toEqual({ sig: "x" });
});

it("leaves a stuck model after 12 seconds", async () => {
  fail = { main: 0 };
  expect(await ask()).toBe("from b1");
}, 18_000);

it("tries the next backup when one hits its own limit", async () => {
  fail = { main: 429, b1: 413 };
  expect(await ask()).toBe("from b2");
  expect(calls.map((c) => c.model)).toEqual(["main", "b1", "b2"]);
});
