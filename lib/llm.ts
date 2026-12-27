import { bedrockChat } from "./bedrock";
import { AppError, Retryable } from "./errors";

/**
 * The model client: Amazon Bedrock when BEDROCK_MODEL_ID is set (as on Amplify), otherwise any
 * OpenAI-compatible API. Both share one message format, and the same timeouts and retries.
 * If the main model fails or runs out of quota, the LLM_FALLBACK_* models take over.
 */
export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string }; [extra: string]: unknown };
export type Message =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };
export type ToolSpec = { type: "function"; function: { name: string; description?: string; parameters: unknown } };
export type Usage = { input: number; output: number };

const ATTEMPTS = 3;
const CALL_TIMEOUT_MS = 30_000;
const SWITCH_TIMEOUT_MS = 12_000; // with a backup ready, don't wait long for a stuck model
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type ChatArgs = { messages: Message[]; tools: ToolSpec[]; signal: AbortSignal; onText: (delta: string) => void };
export type ChatResult = { message: Extract<Message, { role: "assistant" }>; usage: Usage };

type Candidate = { id: string; backup: boolean; run: (args: ChatArgs) => Promise<ChatResult> };

/**
 * The main model first, then the backups. Providers count free limits per model, so a backup can be another
 * model on the same account (the default), or on another provider with its own URL and key.
 */
function candidates(): Candidate[] {
  const { BEDROCK_MODEL_ID, LLM_BASE_URL, LLM_API_KEY, LLM_MODEL, LLM_FALLBACK_BASE_URL, LLM_FALLBACK_API_KEY, LLM_FALLBACK_MODELS } = process.env;
  const list: Candidate[] = [];
  if (BEDROCK_MODEL_ID) list.push({ id: BEDROCK_MODEL_ID, backup: false, run: (a) => bedrockChat(a, BEDROCK_MODEL_ID) });
  else if (LLM_BASE_URL && LLM_API_KEY && LLM_MODEL) list.push({ id: LLM_MODEL, backup: false, run: (a) => openAiChat(a, LLM_BASE_URL, LLM_API_KEY, LLM_MODEL) });
  const elsewhere = !!LLM_FALLBACK_BASE_URL; // the main key is never sent to another provider
  const base = elsewhere ? LLM_FALLBACK_BASE_URL : LLM_BASE_URL;
  const key = elsewhere ? LLM_FALLBACK_API_KEY : LLM_API_KEY;
  if (base && key) {
    for (const model of (LLM_FALLBACK_MODELS ?? "").split(",").map((m) => m.trim()).filter(Boolean)) {
      list.push({ id: model, backup: true, run: (a) => openAiChat(elsewhere ? { ...a, messages: a.messages.map(plain) } : a, base, key, model) });
    }
  }
  return list;
}

/** Drops one provider's extras (such as Gemini's thought signature), which another provider may refuse. */
const plain = (m: Message): Message =>
  m.role === "assistant" && m.tool_calls ? { ...m, tool_calls: m.tool_calls.map(({ id, type, function: f }) => ({ id, type, function: f })) } : m;

// A model that just failed rests, so the next call goes straight to one that works. The main model rests
// longer than a whole turn: Gemini rejects a turn that contains another model's tool calls.
const MAIN_REST_MS = 120_000;
const BACKUP_REST_MS = 15_000;
const restingUntil = new Map<string, number>();

export async function chat(args: ChatArgs): Promise<ChatResult> {
  const all = candidates();
  if (!all.length) throw new AppError("LLM_NOT_CONFIGURED", "Genie's language model is not configured. See .env.example.", 503);
  const attempts = all.length > 1 ? all.length + 1 : ATTEMPTS;
  const ready = (c: Candidate) => (restingUntil.get(c.id) ?? 0) - Date.now();
  let emitted = false;
  const onText = (d: string) => { emitted = true; args.onText(d); };

  for (let attempt = 1; ; attempt++) {
    // First one not resting, in order of preference; if all are resting, the one ready soonest.
    const model = all.find((c) => ready(c) <= 0) ?? all.toSorted((a, b) => ready(a) - ready(b))[0];
    try {
      const backupReady = all.some((c) => c !== model && ready(c) <= 0);
      const signal = AbortSignal.any([args.signal, AbortSignal.timeout(backupReady ? SWITCH_TIMEOUT_MS : CALL_TIMEOUT_MS)]);
      return await model.run({ ...args, signal, onText });
    } catch (e) {
      if (e instanceof AppError && all.length === 1) throw e;
      // Once the user has seen text, a retry would repeat it, so fail instead.
      const giveUp = attempt >= attempts || emitted || args.signal.aborted;
      console.error(`llm attempt ${attempt} (${model.id}) failed:`, (e as Error).message);
      if (giveUp) throw new AppError("LLM_UNAVAILABLE", "Genie is having trouble thinking right now. Your cart is safe. Please try again.", 503);
      const wait = (e instanceof Retryable && e.waitMs) || 0;
      if (all.length > 1) restingUntil.set(model.id, Date.now() + (model.backup ? wait || BACKUP_REST_MS : MAIN_REST_MS));
      const another = all.some((c) => ready(c) <= 0);
      if (!another || all.length === 1) await sleep(Math.min(all.length > 1 ? Math.min(...all.map(ready)) : wait || 500 * 2 ** attempt, 8000));
    }
  }
}

async function openAiChat({ messages, tools, signal, onText }: ChatArgs, base: string, key: string, model: string): Promise<ChatResult> {
  const res = await fetch(`${base.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages, tools, temperature: 0.2, stream: true, stream_options: { include_usage: true } }),
    signal,
  });
  if (!res.ok || !res.body) {
    const body = (await res.text()).slice(0, 300);
    if ([408, 413, 429].includes(res.status) || res.status >= 500) {
      throw new Retryable(`HTTP ${res.status} ${body}`, Number(res.headers.get("retry-after")) * 1000 || undefined);
    }
    console.error(`llm rejected the request: HTTP ${res.status} ${body}`);
    throw new AppError("LLM_REJECTED", "Genie's language model rejected the request. Check the LLM settings.", 502);
  }

  let content = "";
  const calls: ToolCall[] = [];
  const usage: Usage = { input: 0, output: 0 };
  for await (const data of sseData(res.body)) {
    if (data === "[DONE]") break;
    const chunk = JSON.parse(data);
    if (chunk.error) throw new Retryable(JSON.stringify(chunk.error).slice(0, 300));
    if (chunk.usage) Object.assign(usage, { input: chunk.usage.prompt_tokens ?? 0, output: chunk.usage.completion_tokens ?? 0 });
    const delta = chunk.choices?.[0]?.delta;
    if (delta?.content) { content += delta.content; onText(delta.content); }
    for (const part of delta?.tool_calls ?? []) {
      const { index = calls.length, function: fn, ...rest } = part;
      // `rest` keeps provider extras such as Gemini's thought signature, which must be sent back.
      const call = (calls[index] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
      for (const [k, v] of Object.entries(rest)) if (v) call[k] = v;
      if (fn?.name) call.function.name = fn.name;
      call.function.arguments += fn?.arguments ?? "";
    }
  }
  const tool_calls = calls.filter(Boolean).map((c) => ({ ...c, id: c.id || `call_${crypto.randomUUID()}` }));
  if (!content && !tool_calls.length) throw new Retryable("empty reply");
  return { message: { role: "assistant", content: content || null, ...(tool_calls.length && { tool_calls }) }, usage };
}

async function* sseData(body: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const bytes of body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(bytes, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop()!;
    for (const line of lines) if (line.startsWith("data:")) yield line.slice(5).trim();
  }
  if (buffer.startsWith("data:")) yield buffer.slice(5).trim();
}
