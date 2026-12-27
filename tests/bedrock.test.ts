import { expect, it } from "vitest";
import { toBedrock } from "@/lib/bedrock";
import type { Message } from "@/lib/llm";

const call = (id: string, args: string) => ({ id, type: "function" as const, function: { name: "view_cart", arguments: args } });

it("groups tool results into one user turn and keeps roles alternating", () => {
  const messages: Message[] = [
    { role: "system", content: "ignored here" },
    { role: "user", content: "hi" },
    { role: "assistant", content: null, tool_calls: [call("a", '{"x":1}'), call("b", "{broken")] },
    { role: "tool", tool_call_id: "a", content: "1" },
    { role: "tool", tool_call_id: "b", content: "2" },
    { role: "assistant", content: "done" },
  ];
  const out = toBedrock(messages);
  expect(out.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
  expect(out[1].content!.map((c) => c.toolUse?.input)).toEqual([{ x: 1 }, {}]);
  expect(out[2].content!.map((c) => c.toolResult?.toolUseId)).toEqual(["a", "b"]);
});
