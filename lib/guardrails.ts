/**
 * Safety rules as plain code. Every cart and order path calls these, so a confused or
 * manipulated model (ours or someone else's MCP client) cannot get around them.
 */
export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"] as const;
export const HIGH_VALUE_RUPEES = 2000;

export type Profile = { diet: Diet; allergens: string[]; budget: number };
export type DishFacts = { name: string; veg_type: string; jain_friendly: boolean; allergens: string[] };
export type Violation = { code: "ALLERGEN_BLOCKED" | "DIET_BLOCKED"; message: string };

const SYNONYMS: Record<string, string[]> = {
  peanut: ["peanut"], groundnut: ["peanut"], nut: ["peanut", "tree_nut"], "tree nut": ["tree_nut"], treenut: ["tree_nut"],
  cashew: ["tree_nut"], almond: ["tree_nut"], walnut: ["tree_nut"], pistachio: ["tree_nut"],
  dairy: ["dairy"], milk: ["dairy"], lactose: ["dairy"], cheese: ["dairy"], paneer: ["dairy"],
  gluten: ["gluten"], wheat: ["gluten"], soy: ["soy"], soya: ["soy"], egg: ["egg"],
  shellfish: ["shellfish"], prawn: ["shellfish"], shrimp: ["shellfish"], crab: ["shellfish"], seafood: ["shellfish", "fish"],
};

/** "Peanuts" -> peanut, "nuts" -> peanut + tree_nut. Unknown allergens are kept, never dropped. */
export function normalizeAllergens(input: string[]): string[] {
  const out = input.flatMap((raw) => {
    const key = raw.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
    if (!key || key === "none") return [];
    const singular = key.replace(/s$/, "");
    return SYNONYMS[key] ?? SYNONYMS[singular] ?? [singular];
  });
  return [...new Set(out)];
}

/** Allergens the dataset has no tag for. We can only match these on dish names, so we say so. */
export const unverifiedAllergens = (allergens: string[]) =>
  allergens.filter((a) => !(ALLERGENS as readonly string[]).includes(a));

export function checkDish(profile: Profile, dish: DishFacts): Violation[] {
  const out: Violation[] = [];
  const name = dish.name.toLowerCase();
  const hits = profile.allergens.filter((a) => dish.allergens.includes(a) || name.includes(a.replace("_", " ")));
  if (hits.length) out.push({ code: "ALLERGEN_BLOCKED", message: `${dish.name} contains ${hits.join(", ").replaceAll("_", " ")}, which is on your allergen list.` });

  const dietOk = {
    veg: dish.veg_type === "veg",
    eggetarian: dish.veg_type !== "nonveg",
    jain: dish.veg_type === "veg" && dish.jain_friendly,
    nonveg: true,
  }[profile.diet];
  if (!dietOk) out.push({ code: "DIET_BLOCKED", message: `${dish.name} does not fit your ${profile.diet} diet.` });
  return out;
}

/** Reasons an order needs the user to say yes a second time. */
export function secondConfirmationReasons(total: number, budget: number): string[] {
  const out: string[] = [];
  if (total > HIGH_VALUE_RUPEES) out.push(`The total ₹${total} is above ₹${HIGH_VALUE_RUPEES}.`);
  if (total > budget) out.push(`The total ₹${total} is above your budget of ₹${budget}.`);
  return out;
}
