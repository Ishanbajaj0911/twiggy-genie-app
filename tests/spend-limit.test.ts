import { expect, it } from "vitest";
import { isApproval } from "@/lib/agent";
import type { Message } from "@/lib/llm";
import { activeLimit, statedLimit } from "@/lib/spend-limit";

it.each([
  ["a dessert under 150", 150], ["biryani below ₹1,200 please", 1200], ["dinner within Rs. 350", 350], ["up to 1k", 1000],
  ["150 ke andar kuch meetha", 150], ["200 rupaye se kam", 200], ["300 tak ka khana", 300], ["not more than 250", 250],
  ["something in under 30 minutes", null], ["max 2 dosas", null], ["within 5 km", null], ["10 paneer biryanis", null],
  ["spicy under 300 that arrives in under 30 minutes", 300], ["arrives in under 30 minutes, under 300", 300],
])("reads the limit in %j", (text, limit) => expect(statedLimit(text)).toBe(limit));

const user = (content: string): Message => ({ role: "user", content });
const tool = (name: string, content: string): Message[] => [
  { role: "assistant", content: null, tool_calls: [{ id: name, type: "function", function: { name, arguments: "{}" } }] },
  { role: "tool", tool_call_id: name, content },
];
const now = (...m: Message[]) => activeLimit(m, isApproval);

it("keeps the limit until the user changes or lifts it, or orders", () => {
  const first = user("a dessert under 150");
  const refused = tool("add_to_cart", '{"error":{"code":"OVER_LIMIT"}}');
  expect(now(first, user("you choose, anything is fine"))).toBe(150);
  expect(now(first, user("ok"))).toBe(150); // nothing was refused, so this isn't about the limit
  expect(now(first, ...refused, user("no"))).toBe(150);
  expect(now(first, ...refused, user("yes"))).toBeNull();
  expect(now(first, user("make it under 300"))).toBe(300);
  expect(now(first, user("forget the budget"))).toBeNull();
  expect(now(first, ...tool("place_order", '{"status":"PLACED"}'), user("a biryani"))).toBeNull();
  expect(now(first, ...tool("place_order", '{"error":{"code":"EXPIRED"}}'), user("a biryani"))).toBe(150);
});
