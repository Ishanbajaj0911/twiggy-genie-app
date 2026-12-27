import { describe, expect, it } from "vitest";
import { isApproval } from "@/lib/agent";
import { resolveCity, travelMinutes } from "@/lib/geo";
import { checkDish, normalizeAllergens, secondConfirmationReasons, unverifiedAllergens, type Diet } from "@/lib/guardrails";
import { statusAt } from "@/lib/order-status";

const dish = (over = {}) => ({ name: "Test Dish", veg_type: "veg", jain_friendly: true, allergens: [] as string[], ...over });
const allowed = (diet: Diet, d: ReturnType<typeof dish>, allergens: string[] = []) => checkDish({ diet, allergens, budget: 500 }, d).length === 0;

describe("guardrails", () => {
  it("enforces each diet", () => {
    const egg = dish({ veg_type: "egg", jain_friendly: false });
    const meat = dish({ veg_type: "nonveg", jain_friendly: false });
    const onion = dish({ jain_friendly: false });
    expect([allowed("veg", dish()), allowed("veg", egg), allowed("veg", meat)]).toEqual([true, false, false]);
    expect([allowed("eggetarian", dish()), allowed("eggetarian", egg), allowed("eggetarian", meat)]).toEqual([true, true, false]);
    expect([allowed("jain", dish()), allowed("jain", onion), allowed("jain", egg)]).toEqual([true, false, false]);
    expect(allowed("nonveg", meat)).toBe(true);
  });
  it("understands everyday allergen words and never drops unknown ones", () => {
    expect(normalizeAllergens(["Peanuts", "milk", "EGGS", "none", ""])).toEqual(["peanut", "dairy", "egg"]);
    expect(normalizeAllergens(["nuts", "tree-nuts"])).toEqual(["peanut", "tree_nut"]);
    expect(unverifiedAllergens(normalizeAllergens(["sesame", "soy"]))).toEqual(["sesame"]);
  });
  it("blocks by tag, and by name when the dataset has no tag", () => {
    expect(allowed("nonveg", dish({ allergens: ["peanut"] }), ["peanut"])).toBe(false);
    expect(allowed("nonveg", dish({ name: "Fish Fry" }), ["fish"])).toBe(false);
  });
  it("asks again above 2000 or above budget, not at the limit", () => {
    expect(secondConfirmationReasons(2000, 5000)).toHaveLength(0);
    expect(secondConfirmationReasons(2001, 5000)).toHaveLength(1);
    expect(secondConfirmationReasons(501, 500)).toHaveLength(1);
  });
});

describe("approval detection", () => {
  it.each(["yes", "Yes please", "ok", "haan ji", "go ahead", "place the order", "हाँ", "kar do"])("accepts %s", (t) => expect(isApproval(t)).toBe(true));
  it.each(["no", "yes but make it two", "okay, change the address", "wait", "yesterday was good", "nahi", "haan par ruko", "something nice", ""])("rejects %j", (t) => expect(isApproval(t)).toBe(false));
});

describe("delivery and lifecycle", () => {
  it("knows city aliases and travel time grows with distance", () => {
    expect(resolveCity(" bangalore ")).toBe("Bengaluru");
    expect(resolveCity("Atlantis")).toBeUndefined();
    const a = { lat: 12.97, lng: 77.6 };
    expect(travelMinutes(a, { lat: 13.04, lng: 77.6 })).toBeGreaterThan(travelMinutes(a, { lat: 12.98, lng: 77.6 }));
  });
  it("moves through every status in order", () => {
    const placed_at = new Date(0);
    const o = { placed_at, prep_minutes: 10, travel_minutes: 10, cancelled_at: null };
    expect([0, 20, 70, 95, 125].map((s) => statusAt(o, new Date(s * 1000)))).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
  });
});
