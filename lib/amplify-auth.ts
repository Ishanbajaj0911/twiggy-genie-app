import { AppError } from "./errors";

type Credentials = { email: string; password: string };

/** A new client per call: it keeps the signed-in session in memory, which must not leak between users. */
async function client() {
  const { createClient } = await import("@aws-amplifygen3/backend-client-js");
  return createClient(process.env.AMPLIFY_BACKEND_URL!, process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY!);
}

function fail(error: { code?: string; status?: number; message?: string }): never {
  const code = error.code ?? "";
  if (/ALREADY_EXISTS/i.test(code)) throw new AppError("EMAIL_TAKEN", "An account with this email already exists. Log in instead.", 409);
  if (/INVALID_EMAIL_OR_PASSWORD/i.test(code)) throw new AppError("BAD_LOGIN", "Wrong email or password.", 401);
  if (error.status === 429) throw new AppError("RATE_LIMITED", "Too many attempts. Wait a minute and try again.", 429);
  console.error("amplify auth failed:", code, error.message);
  throw new AppError("AUTH_UNAVAILABLE", "Sign-in isn't working right now. Please try again.", 503);
}

/** Amplify Auth stores accounts and checks passwords. Both calls return its user id. */
export const amplifyAuth = {
  get enabled() { return !!process.env.AMPLIFY_BACKEND_URL; },
  async signUp({ email, password }: Credentials): Promise<string> {
    const { data, error } = await (await client()).auth.signUp.email({ email, password });
    if (error || !data?.user) fail(error ?? {});
    return data.user.id;
  },
  async signIn({ email, password }: Credentials): Promise<string> {
    const { data, error } = await (await client()).auth.signIn.email({ email, password });
    if (error || !data?.user) fail(error ?? {});
    return data.user.id;
  },
};
