import { z } from "zod";
import { runTurn } from "@/lib/agent";
import { rateLimit } from "@/lib/auth";
import { clearConversation, finishTurn, startTurn, visibleHistory } from "@/lib/conversation";
import { body, requireUser, route } from "@/lib/http";
import { sse } from "@/lib/sse";

export const maxDuration = 60;

export const GET = route(async (req) => ({ messages: await visibleHistory((await requireUser(req)).id) }));
export const DELETE = route(async (req) => clearConversation((await requireUser(req)).id));

export const POST = route(async (req) => {
  const user = await requireUser(req);
  const { message } = await body(req, z.object({ message: z.string().trim().min(1).max(1000) }));
  await rateLimit(`chat:${user.id}`, 20, 60);
  const convo = await startTurn(user.id);
  return sse(async (send) => {
    let next;
    try {
      next = await runTurn(user, convo, message, send);
    } finally {
      await finishTurn(user.id, next);
    }
  });
});
