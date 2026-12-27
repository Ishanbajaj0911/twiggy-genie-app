import { z } from "zod";
import { reorder } from "@/lib/commerce";
import { body, requireUser, route } from "@/lib/http";

export const POST = route(async (req, { id }) => {
  const user = await requireUser(req);
  return reorder(user.id, id, (await body(req, z.object({ replace_cart: z.boolean().default(false) }))).replace_cart);
});
