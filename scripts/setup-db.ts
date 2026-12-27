import { connectPg, getDb, setup } from "../lib/db";

const url = process.env.DATABASE_URL;
if (url) {
  const { db, exec, close } = await connectPg({ connectionString: url });
  await setup(exec);
  const [n] = await db.query("SELECT (SELECT count(*)::int FROM restaurants) AS restaurants, (SELECT count(*)::int FROM dishes) AS dishes");
  console.log("Hosted database ready:", n);
  await close();
} else if (process.argv.includes("--hosted")) {
  throw new Error("DATABASE_URL is not set. Add it to the host's environment variables.");
} else {
  await getDb();
  console.log("Local embedded database ready in .data/pg");
  process.exit(0);
}
