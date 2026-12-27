import { beforeEach, expect, it, vi } from "vitest";

const accounts = new Map<string, { id: string; password: string }>();
vi.mock("@aws-amplifygen3/backend-client-js", () => ({
  createClient: () => ({ auth: {
    signUp: { email: async ({ email, password }: Record<string, string>) => {
      if (accounts.has(email)) return { data: null, error: { code: "USER_ALREADY_EXISTS", status: 422 } };
      accounts.set(email, { id: `auth-${email}`, password });
      return { data: { user: { id: `auth-${email}` } }, error: null };
    } },
    signIn: { email: async ({ email, password }: Record<string, string>) => {
      const a = accounts.get(email);
      return a?.password === password ? { data: { user: { id: a.id } }, error: null } : { data: null, error: { code: "INVALID_EMAIL_OR_PASSWORD", status: 401 } };
    } },
  } }),
}));

import { createUser, login, profileSchema } from "@/lib/auth";
import { getDb } from "@/lib/db";

const jain = profileSchema.parse({ diet: "jain", city: "Pune" });
beforeEach(() => { vi.stubEnv("AMPLIFY_BACKEND_URL", "https://backend.test"); vi.stubEnv("AMPLIFY_BACKEND_PUBLISHABLE_KEY", "public"); });

it("keeps the password in Amplify and finds the same profile on login", async () => {
  const creds = { email: "a@test.dev", password: "password-1" };
  const id = await createUser(jain, creds);
  expect(await login(creds)).toBe(id);
  const [row] = await (await getDb()).query("SELECT auth_id, password_hash, diet FROM users WHERE id=$1", [id]);
  expect(row).toEqual({ auth_id: "auth-a@test.dev", password_hash: null, diet: "jain" });
});

it("rejects a wrong password and a second account with the same email", async () => {
  const creds = { email: "b@test.dev", password: "password-1" };
  await createUser(jain, creds);
  await expect(login({ ...creds, password: "password-2" })).rejects.toMatchObject({ code: "BAD_LOGIN" });
  await expect(createUser(jain, creds)).rejects.toMatchObject({ code: "EMAIL_TAKEN" });
});

it("recovers when sign-up stopped before the profile was saved", async () => {
  accounts.set("c@test.dev", { id: "auth-c", password: "password-1" });
  const id = await login({ email: "c@test.dev", password: "password-1" });
  expect(await login({ email: "c@test.dev", password: "password-1" })).toBe(id);
});
