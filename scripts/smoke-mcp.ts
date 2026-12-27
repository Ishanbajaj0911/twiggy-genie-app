/** Checks a running deployment over the network with the official MCP client: npm run smoke -- https://your-app */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const base = process.argv[2] ?? "http://localhost:3000";
const post = (path: string, data: object) =>
  fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });

const check = (name: string, ok: boolean, info: unknown = "") => {
  console.log(ok ? "PASS" : "FAIL", name, info);
  if (!ok) process.exitCode = 1;
};

const res = await post("/api/eval/token", { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
const { token } = await res.json();
check("eval token", res.ok && !!token);
check("no token is refused", (await post("/mcp", {})).status === 401);

const client = new Client({ name: "smoke", version: "1" });
await client.connect(new StreamableHTTPClientTransport(new URL(base + "/mcp"), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
const call = async (name: string, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  return { ok: !r.isError, ...JSON.parse((r.content as { text: string }[])[0].text) };
};
check("tools listed", (await client.listTools()).tools.length >= 8);
const s = await call("search_restaurants", { max_price: 300, min_spice: 3, max_eta_minutes: 30 });
check("search", s.ok && s.total_matches > 0, s.note);
check("peanut dish blocked", (await call("add_to_cart", { dish_id: "D0010" })).error?.code === "ALLERGEN_BLOCKED");
check("fake confirmation blocked", !(await call("place_order", { confirmation_id: "cnf_fake" })).ok);
await call("add_to_cart", { dish_id: s.restaurants[0].dishes[0].id });
const p = await call("preview_order");
const o = await call("place_order", { confirmation_id: p.confirmation_id });
check("order placed", o.status === "PLACED", o.order_id);
check("order cancelled", (await call("cancel_order", { order_id: o.order_id })).status === "CANCELLED");
await client.close();
