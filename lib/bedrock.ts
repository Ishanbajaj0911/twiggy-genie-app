import {
  BedrockRuntimeClient, ConverseStreamCommand,
  type ContentBlock, type Message as BedrockMessage, type Tool,
} from "@aws-sdk/client-bedrock-runtime";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { AppError, Retryable } from "./errors";
import type { ChatArgs, ChatResult, Message, ToolCall } from "./llm";

const TEMPORARY = ["ThrottlingException", "ServiceUnavailableException", "InternalServerException", "ModelTimeoutException", "ModelNotReadyException", "ModelStreamErrorException", "TimeoutError", "AbortError"];

let client: BedrockRuntimeClient | undefined;
const getClient = () =>
  (client ??= new BedrockRuntimeClient({
    region: process.env.BEDROCK_REGION ?? process.env.AWS_REGION,
    credentials: fromNodeProviderChain(), // the app's AWS role on Amplify, your AWS login locally
    maxAttempts: 1, // lib/llm.ts does the retrying
  }));

const parse = (json: string) => { try { return JSON.parse(json || "{}"); } catch { return {}; } };

/** Our stored format to Bedrock's: tool results travel as user messages, grouped together. */
export function toBedrock(messages: Message[]): BedrockMessage[] {
  const out: { role: "user" | "assistant"; content: ContentBlock[] }[] = [];
  const push = (role: "user" | "assistant", ...content: ContentBlock[]) => {
    const last = out.at(-1);
    if (last?.role === role) last.content.push(...content);
    else out.push({ role, content });
  };
  for (const m of messages) {
    if (m.role === "user") push("user", { text: m.content });
    if (m.role === "tool") push("user", { toolResult: { toolUseId: m.tool_call_id, content: [{ text: m.content }] } });
    if (m.role === "assistant") {
      push("assistant", ...(m.content ? [{ text: m.content }] : []),
        ...(m.tool_calls ?? []).map((c) => ({ toolUse: { toolUseId: c.id, name: c.function.name, input: parse(c.function.arguments) } })));
    }
  }
  return out;
}

export async function bedrockChat({ messages, tools, signal, onText }: ChatArgs, modelId: string): Promise<ChatResult> {
  let content = "";
  const calls: ToolCall[] = [];
  const usage = { input: 0, output: 0 };
  try {
    const { stream } = await getClient().send(new ConverseStreamCommand({
      modelId,
      system: messages.flatMap((m) => (m.role === "system" ? [{ text: m.content }] : [])),
      messages: toBedrock(messages),
      toolConfig: { tools: tools.map(({ function: f }) => ({ toolSpec: { name: f.name, description: f.description, inputSchema: { json: f.parameters } } }) as Tool) },
      inferenceConfig: { maxTokens: 2000 },
    }), { abortSignal: signal });
    for await (const e of stream ?? []) {
      const start = e.contentBlockStart?.start?.toolUse;
      const delta = e.contentBlockDelta?.delta;
      if (start) calls.push({ id: start.toolUseId!, type: "function", function: { name: start.name!, arguments: "" } });
      if (delta?.toolUse) calls.at(-1)!.function.arguments += delta.toolUse.input ?? "";
      if (delta?.text) { content += delta.text; onText(delta.text); }
      if (e.metadata?.usage) Object.assign(usage, { input: e.metadata.usage.inputTokens ?? 0, output: e.metadata.usage.outputTokens ?? 0 });
    }
  } catch (e) {
    const { name, message } = e as Error;
    if (TEMPORARY.includes(name) || !("$metadata" in (e as object))) throw new Retryable(`${name}: ${message}`);
    console.error(`bedrock rejected the request: ${name}: ${message}`);
    throw new AppError("LLM_REJECTED", "Genie's language model rejected the request. Check the Bedrock settings.", 502);
  }
  if (!content && !calls.length) throw new Retryable("empty reply");
  return { message: { role: "assistant", content: content || null, ...(calls.length && { tool_calls: calls }) }, usage };
}
