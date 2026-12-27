import { createUser, issueToken, profileSchema, rateLimit } from "@/lib/auth";
import { body, clientIp, route } from "@/lib/http";

/** Contract endpoint for automated tests: a fresh user with this profile, and their MCP token. */
export const POST = route(async (req) => {
  await rateLimit(`eval:${clientIp(req)}`, 120, 60);
  const profile = await body(req, profileSchema);
  return { token: await issueToken(await createUser(profile), "mcp") };
});
