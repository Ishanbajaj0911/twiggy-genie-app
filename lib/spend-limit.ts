import type { Message } from "./llm";

const NOT_MONEY = String.raw`(?![\d,.]*\s*(?:min|hour|hr|km|star|people|person|k?cal|gram|g\b|%))`;
const ENGLISH = new RegExp(String.raw`\b(?:under|below|within|less than|(?:not |no )?more than|up ?to|at most|max(?:imum)?|budget(?: is| of)?)\s*(?:rs\.?|inr|₹|rupees)?\s*(\d[\d,]*)(k\b)?${NOT_MONEY}`, "i");
const HINGLISH = /(\d[\d,]*)(k\b)?\s*(?:rupees|rupaye|rupay|rs\.?|₹)?\s*(?:(?:ke|se)\s*(?:andar|under|niche|neeche|kam)|tak)(?![a-z])/i;
const LIFTED = /\b(no (price )?limit|any price|price (doesn'?t|does not) matter|(forget|ignore) the (price|budget|limit))\b/i;

/** The rupee limit stated in one message, e.g. "a dessert under 150" or "150 ke andar". */
export function statedLimit(text: string): number | null {
  const m = ENGLISH.exec(text) ?? HINGLISH.exec(text);
  if (!m) return null;
  const amount = Number(m[1].replaceAll(",", "")) * (m[2] ? 1000 : 1);
  return amount >= 20 ? amount : null; // smaller numbers are counts, not prices
}

/**
 * The limit in force now, read from the user's own words so the model can't forget it. It holds until the
 * user states a new one, lifts it, says yes right after being told it was exceeded, or places the order.
 */
export function activeLimit(messages: Message[], isYes: (text: string) => boolean): number | null {
  let limit: number | null = null;
  let exceeded = false;
  const orderCalls = new Set<string>();
  for (const m of messages) {
    if (m.role === "user") {
      const stated = statedLimit(m.content);
      if (stated) limit = stated;
      else if (LIFTED.test(m.content) || (exceeded && isYes(m.content))) limit = null;
      exceeded = false;
    } else if (m.role === "assistant") {
      for (const c of m.tool_calls ?? []) if (c.function.name === "place_order") orderCalls.add(c.id);
    } else if (m.role === "tool") {
      if (m.content.includes('"OVER_LIMIT"')) exceeded = true;
      if (orderCalls.has(m.tool_call_id) && !m.content.includes('"error"')) limit = null;
    }
  }
  return limit;
}
