import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

/** For uptime monitors: 200 only when the app can reach its database. */
export async function GET() {
  try {
    await (await getDb()).query("SELECT 1");
    return Response.json({ status: "ok" });
  } catch (e) {
    console.error("health check failed:", e);
    return Response.json({ status: "database unavailable" }, { status: 503 });
  }
}
