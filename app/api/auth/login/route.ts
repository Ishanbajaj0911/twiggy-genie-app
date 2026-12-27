import { credentialsSchema, issueToken, login, rateLimit } from "@/lib/auth";
import { body, clientIp, route, setSession } from "@/lib/http";

export const POST = route(async (req) => {
  const input = await body(req, credentialsSchema);
  await rateLimit(`login:${clientIp(req)}`, 30, 600);
  await rateLimit(`login:${input.email}`, 10, 600);
  await setSession(await issueToken(await login(input), "session"));
});
