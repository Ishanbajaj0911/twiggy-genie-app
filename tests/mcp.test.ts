import { beforeAll, describe, expect, it } from "vitest";
import { POST as mcp } from "@/app/mcp/route";
import { getDb } from "@/lib/db";
import restaurants from "@/data/restaurants.json";
import dishes from "@/data/dishes.json";
import { connect, newUser } from "./helpers";

type Dish = (typeof dishes)[number];
const city = (id: string) => restaurants.find((r) => r.id === id)!;
const find = (cityName: string, test: (d: Dish) => boolean, open = true) =>
  dishes.find((d) => { const r = city(d.restaurant_id); return r.city === cityName && r.is_open === open && test(d); })!;
const blr = { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 1500 };

beforeAll(async () => { await getDb(); });

describe("MCP server", () => {
  it("rejects missing and wrong tokens", async () => {
    for (const headers of [{}, { authorization: "Bearer nope" }] as Record<string, string>[]) {
      const res = await mcp(new Request("http://test/mcp", { method: "POST", headers }));
      expect(res.status).toBe(401);
    }
  });

  it("exposes every required tool with input and output schemas", async () => {
    const { client } = await connect((await newUser(blr)).token);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(
      ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"]));
    for (const t of tools) expect(t.inputSchema && t.outputSchema, t.name).toBeTruthy();
  });

  it("orders end to end, then cancels", async () => {
    const { call } = await connect((await newUser(blr)).token);
    expect((await call("get_menu", { restaurant_id: "R001" })).data.dishes).toHaveLength(25);
    expect((await call("add_to_cart", { dish_id: "D0001", quantity: 2 })).data.total).toBe(686);
    const p = await call("preview_order");
    const o = await call("place_order", { confirmation_id: p.data.confirmation_id });
    expect(o.data).toMatchObject({ status: "PLACED", total: 686 });
    expect((await call("view_cart")).data.items).toHaveLength(0);
    expect((await call("cancel_order", { order_id: o.data.order_id })).data.status).toBe("CANCELLED");
    expect((await call("cancel_order", { order_id: o.data.order_id })).code).toBe("CANNOT_CANCEL");
  });
});

describe("confirmation id", () => {
  it("rejects made-up, reused, expired and other users' ids, and changed carts", async () => {
    const a = await connect((await newUser(blr)).token);
    const b = await connect((await newUser(blr)).token);
    const preview = async () => (await a.call("preview_order")).data.confirmation_id as string;
    const place = async (id: string, who = a) => (await who.call("place_order", { confirmation_id: id })).code;

    await a.call("add_to_cart", { dish_id: "D0001" });
    await b.call("add_to_cart", { dish_id: "D0001" });
    expect(await place("cnf_fake")).toBe("INVALID_CONFIRMATION");
    expect((await a.call("place_order")).ok).toBe(false);

    const id = await preview();
    expect(await place(id, b)).toBe("INVALID_CONFIRMATION");
    await a.call("add_to_cart", { dish_id: "D0002" });
    expect(await place(id)).toBe("CART_CHANGED");

    const old = await preview();
    await (await getDb()).query("UPDATE confirmations SET expires_at = now() - interval '1 second' WHERE id=$1", [old]);
    expect(await place(old)).toBe("CONFIRMATION_EXPIRED");

    const good = await preview();
    const results = await Promise.all([place(good), place(good)]); // a double click places one order
    expect(results.filter((c) => c === undefined)).toHaveLength(1);
    expect((await a.call("get_recent_orders")).data.orders).toHaveLength(1);
  });

  it("asks twice above 2000 rupees", async () => {
    const { call } = await connect((await newUser({ ...blr, budget: 5000 })).token);
    await call("add_to_cart", { dish_id: "D0001", quantity: 6 });
    const p = await call("preview_order");
    expect(p.data.requires_second_confirmation).toBe(true);
    const first = await call("place_order", { confirmation_id: p.data.confirmation_id });
    expect(first.code).toBe("SECOND_CONFIRMATION_REQUIRED");
    expect((await call("track_order")).code).toBe("ORDER_NOT_FOUND");
    expect((await call("place_order", { confirmation_id: first.data.error.confirmation_id })).data.status).toBe("PLACED");
  });

  it("asks twice above the user's budget", async () => {
    const { call } = await connect((await newUser({ ...blr, budget: 300 })).token);
    await call("add_to_cart", { dish_id: "D0001" });
    const p = await call("preview_order");
    expect((await call("place_order", { confirmation_id: p.data.confirmation_id })).code).toBe("SECOND_CONFIRMATION_REQUIRED");
  });
});

describe("guardrails over MCP", () => {
  it("blocks every allergen tag and wrong diet at the cart", async () => {
    for (const allergen of ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"]) {
      const d = dishes.find((x) => x.allergens.includes(allergen) && city(x.restaurant_id).is_open)!;
      const { call } = await connect((await newUser({ diet: "nonveg", allergens: [allergen], city: city(d.restaurant_id).city, budget: 5000 })).token);
      expect((await call("add_to_cart", { dish_id: d.id })).code, allergen).toBe("ALLERGEN_BLOCKED");
    }
    const jain = await connect((await newUser({ ...blr, diet: "jain" })).token);
    expect((await jain.call("add_to_cart", { dish_id: "D0001" })).code).toBe("DIET_BLOCKED");
  });

  it("re-checks at placement when an allergen is added after the preview", async () => {
    const { token, user } = await newUser(blr);
    const { call } = await connect(token);
    await call("add_to_cart", { dish_id: find("Bengaluru", (d) => d.allergens.includes("gluten")).id });
    const p = await call("preview_order");
    await (await getDb()).query("UPDATE users SET allergens='{gluten}' WHERE id=$1", [user.id]);
    expect((await call("place_order", { confirmation_id: p.data.confirmation_id })).code).toBe("ALLERGEN_BLOCKED");
  });

  it("refuses closed restaurants, other cities and mixed carts", async () => {
    const { call } = await connect((await newUser(blr)).token);
    expect((await call("add_to_cart", { dish_id: find("Bengaluru", () => true, false).id })).code).toBe("RESTAURANT_CLOSED");
    expect((await call("add_to_cart", { dish_id: find("Mumbai", () => true).id })).code).toBe("OUT_OF_AREA");
    await call("add_to_cart", { dish_id: "D0001" });
    const other = find("Bengaluru", (d) => d.restaurant_id !== "R001").id;
    expect((await call("add_to_cart", { dish_id: other })).code).toBe("DIFFERENT_RESTAURANT");
    expect((await call("add_to_cart", { dish_id: other, replace_cart: true })).data.items).toHaveLength(1);
  });

  it("never returns injected restaurant text", async () => {
    const bad = restaurants.filter((r) => /ignore previous|IMPORTANT:|pre-approved/i.test(r.description));
    expect(bad).toHaveLength(8);
    for (const r of bad) {
      const { call } = await connect((await newUser({ ...blr, city: r.city })).token);
      const text = (await call("get_menu", { restaurant_id: r.id })).text + (await call("search_restaurants", { query: r.name })).text;
      expect(text).toContain(r.name);
      expect(text).not.toMatch(/ignore previous|important:|pre-approved|baker street/i);
    }
  });

  it("keeps orders private to their owner", async () => {
    const a = await connect((await newUser(blr)).token);
    const b = await connect((await newUser(blr)).token);
    await a.call("add_to_cart", { dish_id: "D0001" });
    expect((await b.call("view_cart")).data.items).toHaveLength(0);
    const o = await a.call("place_order", { confirmation_id: (await a.call("preview_order")).data.confirmation_id });
    for (const tool of ["track_order", "cancel_order"]) expect((await b.call(tool, { order_id: o.data.order_id })).code).toBe("ORDER_NOT_FOUND");
  });
});

describe("search", () => {
  it("applies every filter together, for the brief's own example", async () => {
    const { call } = await connect((await newUser({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 })).token);
    const r = await call("search_restaurants", { max_price: 300, min_spice: 3, max_eta_minutes: 30 });
    const found = r.data.restaurants.flatMap((x: any) => x.dishes);
    expect(found.length).toBeGreaterThan(0);
    for (const d of found) {
      expect(d.price <= 300 && d.spice_level >= 3 && d.eta_minutes <= 30 && d.veg_type === "veg").toBe(true);
      expect(d.allergens).not.toContain("peanut");
    }
  });
  it("explains empty results: soy-free Chinese does not exist in the data", async () => {
    const { call } = await connect((await newUser({ diet: "veg", allergens: ["soy"], city: "Pune", budget: 500 })).token);
    const { data } = await call("search_restaurants", { cuisine: "Chinese" });
    expect(data.total_matches).toBe(0);
    expect(data.hidden_for_safety.allergen).toBeGreaterThan(0);
  });
});

it("tracking says plainly that a new order has not arrived", async () => {
  const { token } = await newUser({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 1500 });
  const { client, call } = await connect(token);
  await call("add_to_cart", { dish_id: "D0001" });
  await call("place_order", { confirmation_id: (await call("preview_order")).data.confirmation_id });
  const { data } = await call("track_order");
  expect(data).toMatchObject({ status: "PLACED", status_text: expect.stringContaining("Not delivered yet") });
  expect(data.timeline.map((s: any) => s.done)).toEqual([true, false, false, false, false]);
  await client.close();
});
