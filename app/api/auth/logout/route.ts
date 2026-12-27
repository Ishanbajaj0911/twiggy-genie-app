import { cookies } from "next/headers";
import { revokeToken, SESSION_COOKIE } from "@/lib/auth";
import { route } from "@/lib/http";

export const POST = route(async () => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await revokeToken(token);
  jar.delete(SESSION_COOKIE);
});
