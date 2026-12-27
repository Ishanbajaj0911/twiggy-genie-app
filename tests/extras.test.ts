import { afterEach, expect, it, vi } from "vitest";
import { addToCart, placeOrder, previewOrder, reorder, viewCart } from "@/lib/commerce";
import { updateProfile } from "@/lib/auth";
import { addAsGuest, closeGroup, guestView, hostView, openGroup } from "@/lib/group";
import { ideas, suggestDishes, timeOfDay } from "@/lib/suggest";
import dishes from "@/data/dishes.json";
import { newUser } from "./helpers";

afterEach(() => vi.unstubAllGlobals());
const host = async (over = {}) => (await newUser({ diet: "nonveg", allergens: ["peanut"], city: "Bengaluru", budget: 1900, ...over })).user;
const menu = dishes.filter((d) => d.restaurant_id === "R001");
const safe = menu.find((d) => d.id !== "D0001" && !d.allergens.includes("peanut"))!;
const peanut = menu.find((d) => d.allergens.includes("peanut"))!;

it("lets a friend add to the host's cart, and voids the host's earlier approval", async () => {
  const u = await host();
  await expect(openGroup(u.id)).rejects.toMatchObject({ code: "CART_EMPTY" });
  await addToCart(u.id, { dish_id: "D0001", quantity: 1 });
  const { token } = await openGroup(u.id);
  const { confirmation_id } = await previewOrder(u.id);
  await addAsGuest(token, { guest: "Riya", dish_id: safe.id, quantity: 1 });
  expect((await viewCart(u.id)).items).toHaveLength(2);
  expect((await hostView(u.id)).added).toEqual([{ guest: "Riya", name: safe.name, quantity: 1 }]);
  await expect(placeOrder(u.id, confirmation_id)).rejects.toMatchObject({ code: "CART_CHANGED" });
  await placeOrder(u.id, (await previewOrder(u.id)).confirmation_id);
  await expect(guestView(token)).rejects.toMatchObject({ code: "GROUP_CLOSED" }); // ordered: link is dead
});

it("keeps the host's allergy rules and private details away from friends", async () => {
  const u = await host();
  await addToCart(u.id, { dish_id: "D0001", quantity: 1 });
  const { token } = await openGroup(u.id);
  const view = await guestView(token);
  expect(view.menu.some((d) => d.id === peanut.id)).toBe(false);
  expect(JSON.stringify(view)).not.toMatch(/address|email|budget|MG Road/);
  await expect(addAsGuest(token, { guest: "Riya", dish_id: peanut.id, quantity: 1 })).rejects.toMatchObject({ code: "NOT_AVAILABLE", message: expect.not.stringContaining("peanut") });
  await expect(addAsGuest("wrong", { guest: "X", dish_id: safe.id, quantity: 1 })).rejects.toMatchObject({ code: "GROUP_CLOSED" });
  await closeGroup(u.id);
  await expect(guestView(token)).rejects.toMatchObject({ code: "GROUP_CLOSED" });
});

it("picks ideas by weather, then by time in India", () => {
  expect(timeOfDay(new Date("2026-12-27T02:30:00Z"))).toBe("breakfast"); // 8:00 in India
  expect(timeOfDay(new Date("2026-12-27T19:00:00Z"))).toBe("late night"); // 0:30 in India
  expect(ideas("dinner", { temperature_c: 25, raining: true })[0].reason).toBe("Good for the rain");
  expect(ideas("dinner", { temperature_c: 36, raining: false })[0].dish).toBe("Fruit Custard");
  expect(ideas("lunch", null)[0].dish).toBe("Veg Thali");
});

it("suggests only safe dishes, with or without the weather service", async () => {
  vi.stubGlobal("fetch", async () => { throw new Error("offline"); });
  const a = await suggestDishes(await host({ diet: "jain", budget: 400, city: "Pune" }));
  expect(a.weather).toBeNull();
  vi.stubGlobal("fetch", async () => Response.json({ current: { temperature_2m: 24.4, weather_code: 61 } }));
  const b = await suggestDishes(await host({ diet: "veg", city: "Mumbai" }));
  expect(b.weather).toEqual({ temperature_c: 24, raining: true });
  for (const [r, ok] of [[a, (d: any) => d.jain_friendly && d.price <= 400], [b, (d: any) => d.veg_type === "veg"]] as const) {
    expect(r.suggestions.length).toBeGreaterThan(0);
    for (const s of r.suggestions) {
      const d = dishes.find((x) => x.id === s.dish_id)!;
      expect(ok(d) && !d.allergens.includes("peanut"), s.name).toBe(true);
    }
  }
});

it("orders again into an empty cart, and never past the safety rules", async () => {
  const u = await host({ allergens: [] });
  await addToCart(u.id, { dish_id: safe.id, quantity: 2 });
  await addToCart(u.id, { dish_id: peanut.id, quantity: 1 });
  const { order_id } = await placeOrder(u.id, (await previewOrder(u.id)).confirmation_id);
  expect((await reorder(u.id, order_id, false)).items).toHaveLength(2);
  await expect(reorder(u.id, order_id, false)).rejects.toMatchObject({ code: "CART_NOT_EMPTY" });
  await updateProfile(u.id, { diet: "nonveg", allergens: ["peanut"], budget: 1900, city: "Bengaluru", address: "" } as Parameters<typeof updateProfile>[1]);
  const again = await reorder(u.id, order_id, true);
  expect(again.items.map((i) => [i.dish_id, i.quantity])).toEqual([[safe.id, 2]]);
  expect(again.left_out).toEqual([peanut.name]);
  await expect(reorder((await host()).id, order_id, true)).rejects.toMatchObject({ code: "ORDER_NOT_FOUND" });
});
