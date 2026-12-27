import { z } from "zod";
import { addToCart, updateCartItem, viewCart } from "@/lib/commerce";
import { body, requireUser, route } from "@/lib/http";

const dish_id = z.string().max(20);

export const GET = route(async (req) => viewCart((await requireUser(req)).id));
export const POST = route(async (req) => {
  const user = await requireUser(req);
  return addToCart(user.id, await body(req, z.object({ dish_id, quantity: z.number().int().min(1).max(20).default(1), replace_cart: z.boolean().optional() })));
});
export const PATCH = route(async (req) => {
  const user = await requireUser(req);
  return updateCartItem(user.id, await body(req, z.object({ dish_id, quantity: z.number().int().min(0).max(20) })));
});
