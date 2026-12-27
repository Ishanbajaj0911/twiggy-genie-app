import { issueToken, rateLimit } from "@/lib/auth";
import { requireUser, route } from "@/lib/http";

/** A personal token for connecting an outside assistant. Shown once; only its hash is stored. */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  await rateLimit(`mcp-token:${user.id}`, 10, 600);
  return { token: await issueToken(user.id, "mcp") };
});
