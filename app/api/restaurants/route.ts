import { z } from "zod";
import { searchRestaurants } from "@/lib/commerce";
import { normalizeAllergens } from "@/lib/guardrails";
import { requireUser, route } from "@/lib/http";

const num = z.coerce.number().optional();
const schema = z.object({
  query: z.string().max(100).optional(), cuisine: z.string().max(40).optional(),
  veg_only: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  max_price: num, min_rating: num, max_eta_minutes: num, min_spice: num, max_spice: num,
  exclude_allergens: z.string().transform((s) => normalizeAllergens(s.split(","))).optional(),
  sort: z.enum(["rating", "eta", "price"]).optional(), limit: z.coerce.number().int().min(1).max(20).optional(),
});

export const GET = route(async (req) => {
  const user = await requireUser(req);
  return searchRestaurants(user.id, schema.parse(Object.fromEntries(new URL(req.url).searchParams)));
});
