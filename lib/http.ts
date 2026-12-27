import { cookies } from "next/headers";
import { z } from "zod";
import { bearer, SESSION_COOKIE, SESSION_SECONDS, userFromToken, type User } from "./auth";
import { AppError } from "./errors";

type Ctx = { params: Promise<Record<string, string>> };

/** Wraps a route handler: JSON results, and consistent JSON errors. */
export const route =
  (fn: (req: Request, params: Record<string, string>) => Promise<unknown>) =>
  async (req: Request, ctx: Ctx): Promise<Response> => {
    try {
      const out = await fn(req, await ctx.params);
      return out instanceof Response ? out : Response.json(out ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };

export function errorResponse(e: unknown): Response {
  if (e instanceof z.ZodError) e = new AppError("INVALID_INPUT", z.prettifyError(e));
  if (!(e instanceof AppError)) {
    console.error(e);
    e = new AppError("INTERNAL", "Something went wrong. Please try again.", 500);
  }
  return Response.json(e, { status: (e as AppError).status });
}

export async function currentUser(): Promise<User | null> {
  return userFromToken((await cookies()).get(SESSION_COOKIE)?.value);
}

/** Accepts a bearer token (API clients, evals) or the browser session cookie. */
export async function requireUser(req: Request): Promise<User> {
  const user = (await userFromToken(bearer(req))) ?? (await currentUser());
  if (!user) throw new AppError("UNAUTHORIZED", "Log in or send a valid bearer token.", 401);
  return user;
}

export async function setSession(token: string) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: SESSION_SECONDS,
  });
}

/** Requires a JSON content type, which browsers won't send cross-site without a CORS check. */
export async function body<T extends z.ZodType>(req: Request, schema: T): Promise<z.output<T>> {
  if (!req.headers.get("content-type")?.includes("application/json")) throw new AppError("INVALID_INPUT", "Send a JSON body.", 415);
  let json: unknown;
  try { json = await req.json(); } catch { throw new AppError("INVALID_INPUT", "The body is not valid JSON."); }
  return schema.parse(json);
}

export const clientIp = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
