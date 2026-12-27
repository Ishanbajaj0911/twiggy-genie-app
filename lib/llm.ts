import { bedrockChat } from "./bedrock";
import { AppError, Retryable } from "./errors";

/**
 * The model client: Amazon Bedrock when BEDROCK_MODEL_ID is set (as on Amplify), otherwise any
 * OpenAI-compatible API. Both share one message format, and the same timeouts and retries.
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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type ChatArgs = { messages: Message[]; tools: ToolSpec[]; signal: AbortSignal; onText: (delta: string) => void };
export type ChatResult = { message: Extract<Message, { role: "assistant" }>; usage: Usage };

export async function chat(args: ChatArgs): Promise<ChatResult> {
  const { BEDROCK_MODEL_ID, LLM_BASE_URL, LLM_API_KEY, LLM_MODEL } = process.env;
  if (!BEDROCK_MODEL_ID && (!LLM_BASE_URL || !LLM_API_KEY || !LLM_MODEL)) {
    throw new AppError("LLM_NOT_CONFIGURED", "Genie's language model is not configured. See .env.example.", 503);
  }
  let emitted = false;
  const onText = (d: string) => { emitted = true; args.onText(d); };

  for (let attempt = 1; ; attempt++) {
    try {
      const signal = AbortSignal.any([args.signal, AbortSignal.timeout(CALL_TIMEOUT_MS)]);
      const call = { ...args, signal, onText };
      return BEDROCK_MODEL_ID ? await bedrockChat(call, BEDROCK_MODEL_ID) : await openAiChat(call, LLM_BASE_URL!, LLM_API_KEY!, LLM_MODEL!);
    } catch (e) {
      if (e instanceof AppError) throw e;
      // Once the user has seen text, a retry would repeat it, so fail instead.
      const giveUp = attempt >= ATTEMPTS || emitted || args.signal.aborted;
      console.error(`llm attempt ${attempt} failed:`, (e as Error).message);
      if (giveUp) throw new AppError("LLM_UNAVAILABLE", "Genie is having trouble thinking right now. Your cart is safe. Please try again.", 503);
      await sleep(Math.min((e instanceof Retryable && e.waitMs) || 500 * 2 ** attempt, 8000));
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
    if (res.status === 408 || res.status === 429 || res.status >= 500) {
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
