import { createUser, credentialsSchema, issueToken, profileSchema, rateLimit } from "@/lib/auth";
import { body, clientIp, route, setSession } from "@/lib/http";

export const POST = route(async (req) => {
  await rateLimit(`signup:${clientIp(req)}`, 10, 600);
  const input = await body(req, credentialsSchema.extend({ profile: profileSchema }));
  await setSession(await issueToken(await createUser(input.profile, input), "session"));
});
