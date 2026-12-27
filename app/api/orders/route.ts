import { z } from "zod";
import { placeOrder, recentOrders } from "@/lib/commerce";
import { body, requireUser, route } from "@/lib/http";

export const GET = route(async (req) => recentOrders((await requireUser(req)).id, 10));
export const POST = route(async (req) => {
  const user = await requireUser(req);
  return placeOrder(user.id, (await body(req, z.object({ confirmation_id: z.string().max(100) }))).confirmation_id);
});
