import { z } from "zod";
import { rateLimit } from "@/lib/auth";
import { addAsGuest, guestView } from "@/lib/group";
import { body, clientIp, route } from "@/lib/http";

// No login: holding the link is the permission, and it only allows viewing and adding.
export const GET = route(async (req, { token }) => {
  await rateLimit(`group-view:${clientIp(req)}`, 120, 60);
  return guestView(token);
});
export const POST = route(async (req, { token }) => {
  await rateLimit(`group-add:${clientIp(req)}`, 20, 60);
  return addAsGuest(token, await body(req, z.object({
    guest: z.string().trim().min(1, "Enter your name").max(30), dish_id: z.string().max(20), quantity: z.number().int().min(1).max(5),
  })));
});
