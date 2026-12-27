import type { Conversation } from "./agent";
import { getDb } from "./db";
import { AppError } from "./errors";
import type { Message } from "./llm";

/** Loads the conversation and marks it busy, so two tabs can't run turns over each other. */
export async function startTurn(userId: string): Promise<Conversation> {
  const db = await getDb();
  await db.query("INSERT INTO conversations (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [userId]);
  const [c] = await db.query<{ messages: Message[]; pending: string | null }>(
    `UPDATE conversations SET busy_until = now() + interval '65 seconds'
     WHERE user_id=$1 AND (busy_until IS NULL OR busy_until < now()) RETURNING messages, pending_confirmation AS pending`,
    [userId],
  );
  if (!c) throw new AppError("BUSY", "Genie is still answering your last message.", 409);
  return c;
}

export async function finishTurn(userId: string, c?: Conversation) {
  const db = await getDb();
  if (!c) await db.query("UPDATE conversations SET busy_until=NULL WHERE user_id=$1", [userId]);
  else await db.query("UPDATE conversations SET messages=$2::jsonb, pending_confirmation=$3, busy_until=NULL WHERE user_id=$1", [userId, JSON.stringify(c.messages), c.pending]);
}

/** What the chat window needs to redraw itself: only the visible words. */
export async function visibleHistory(userId: string) {
  const [c] = await (await getDb()).query<{ messages: Message[] }>("SELECT messages FROM conversations WHERE user_id=$1", [userId]);
  return (c?.messages ?? []).flatMap((m) => ((m.role === "user" || m.role === "assistant") && m.content ? [{ role: m.role, text: m.content }] : []));
}

export async function clearConversation(userId: string) {
  await (await getDb()).query("DELETE FROM conversations WHERE user_id=$1 AND (busy_until IS NULL OR busy_until < now())", [userId]);
}
