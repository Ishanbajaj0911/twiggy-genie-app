import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { getDb } from "./db";
import { amplifyAuth } from "./amplify-auth";
import { AppError } from "./errors";
import { CITIES, resolveArea, resolveCity } from "./geo";
import { DIETS, normalizeAllergens, type Profile } from "./guardrails";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export const SESSION_COOKIE = "twiggy_session";
const DAY = 86_400;
export const SESSION_SECONDS = 14 * DAY;
const MCP_TOKEN_SECONDS = 60 * DAY;

export type User = Profile & { id: string; email: string | null; city: string; address: string; lat: number; lng: number };
const USER_COLUMNS = "u.id, u.email, u.diet, u.allergens, u.budget, u.city, u.address, u.lat, u.lng";

export const profileSchema = z.object({
  diet: z.enum(DIETS).default("nonveg"),
  allergens: z.array(z.string().max(40)).max(20).default([]),
  budget: z.number().int().min(1).max(100_000).default(500),
  city: z.string().max(40).default("Bengaluru"),
  area: z.string().max(60).optional(),
  address: z.string().trim().max(200).optional(),
});
export const credentialsSchema = z.object({
  email: z.email().max(200).transform((e) => e.toLowerCase()),
  password: z.string().min(8, "Use at least 8 characters").max(200),
});

function toRow(p: z.output<typeof profileSchema>) {
  const city = resolveCity(p.city);
  if (!city) throw new AppError("UNKNOWN_CITY", `Twiggy delivers in ${CITIES.join(", ")}.`);
  const area = resolveArea(city, p.area);
  const address = [p.address, area.area, city].filter(Boolean).join(", ");
  return [p.diet, normalizeAllergens(p.allergens), p.budget, city, address, area.lat, area.lng];
}

type Credentials = z.output<typeof credentialsSchema>;
const EMAIL_TAKEN = () => new AppError("EMAIL_TAKEN", "An account with this email already exists. Log in instead.", 409);

/** Creates a user. With credentials, the account itself lives in Amplify Auth (or, locally, in our table). */
export async function createUser(profile: z.output<typeof profileSchema>, creds?: Credentials): Promise<string> {
  const row = toRow(profile); // reject a bad profile before creating an account
  const authId = creds && amplifyAuth.enabled ? await amplifyAuth.signUp(creds) : null;
  return insertUser(row, creds?.email ?? null, authId, creds && !authId ? await hashPassword(creds.password) : null);
}

async function insertUser(row: ReturnType<typeof toRow>, email: string | null, authId: string | null, hash: string | null) {
  const rows = await (await getDb()).query<{ id: string }>(
    `INSERT INTO users (diet, allergens, budget, city, address, lat, lng, email, auth_id, password_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT DO NOTHING RETURNING id`,
    [...row, email, authId, hash],
  );
  if (!rows[0]) throw EMAIL_TAKEN();
  return rows[0].id;
}

async function hashPassword(password: string, salt = randomBytes(16)) {
  return `${salt.toString("hex")}:${(await scrypt(password, salt, 64)).toString("hex")}`;
}

export async function updateProfile(userId: string, profile: z.output<typeof profileSchema>) {
  await (await getDb()).query(
    "UPDATE users SET diet=$1, allergens=$2, budget=$3, city=$4, address=$5, lat=$6, lng=$7 WHERE id=$8",
    [...toRow(profile), userId],
  );
}

/** Checks the password and returns our user id. */
export async function login(creds: Credentials): Promise<string> {
  const db = await getDb();
  if (amplifyAuth.enabled) {
    const authId = await amplifyAuth.signIn(creds);
    const [u] = await db.query<{ id: string }>("SELECT id FROM users WHERE auth_id=$1", [authId]);
    // An account without a profile means sign-up was cut short: start it with defaults.
    return u?.id ?? insertUser(toRow(profileSchema.parse({})), creds.email, authId, null);
  }
  const [u] = await db.query<{ id: string; password_hash: string | null }>("SELECT id, password_hash FROM users WHERE email=$1", [creds.email]);
  // Hash even when the user is missing, so response time does not reveal which emails exist.
  const expected = u?.password_hash ?? `${"0".repeat(32)}:${"0".repeat(128)}`;
  const actual = await hashPassword(creds.password, Buffer.from(expected.split(":")[0], "hex"));
  if (!timingSafeEqual(Buffer.from(actual), Buffer.from(expected)) || !u) throw new AppError("BAD_LOGIN", "Wrong email or password.", 401);
  return u.id;
}

export async function issueToken(userId: string, kind: "session" | "mcp"): Promise<string> {
  const token = `${kind === "mcp" ? "twg_" : ""}${randomBytes(32).toString("base64url")}`;
  await (await getDb()).query("INSERT INTO tokens VALUES ($1, $2, $3, now() + $4 * interval '1 second')", [
    sha256(token), userId, kind, kind === "mcp" ? MCP_TOKEN_SECONDS : SESSION_SECONDS,
  ]);
  return token;
}

export async function revokeToken(token: string) {
  await (await getDb()).query("DELETE FROM tokens WHERE token_hash=$1", [sha256(token)]);
}

export async function userFromToken(token: string | undefined | null): Promise<User | null> {
  if (!token) return null;
  const [u] = await (await getDb()).query<User>(
    `SELECT ${USER_COLUMNS} FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash=$1 AND t.expires_at > now()`,
    [sha256(token)],
  );
  return u ?? null;
}

export const bearer = (req: Request) => req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];

/** Fixed-window limiter kept in Postgres so it holds across serverless instances. */
export async function rateLimit(key: string, max: number, windowSeconds: number) {
  const [r] = await (await getDb()).query<{ hits: number }>(
    `INSERT INTO rate_limits VALUES ($1, 1, now() + $2 * interval '1 second')
     ON CONFLICT (key) DO UPDATE SET
       hits = CASE WHEN rate_limits.resets_at < now() THEN 1 ELSE rate_limits.hits + 1 END,
       resets_at = CASE WHEN rate_limits.resets_at < now() THEN excluded.resets_at ELSE rate_limits.resets_at END
     RETURNING hits`,
    [key, windowSeconds],
  );
  if (r.hits > max) throw new AppError("RATE_LIMITED", "Too many requests. Wait a minute and try again.", 429);
}
