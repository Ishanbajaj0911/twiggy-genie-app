import { rateLimit } from "@/lib/auth";
import { closeGroup, hostView, openGroup } from "@/lib/group";
import { requireUser, route } from "@/lib/http";

export const GET = route(async (req) => hostView((await requireUser(req)).id));
export const POST = route(async (req) => {
  const user = await requireUser(req);
  await rateLimit(`group-open:${user.id}`, 10, 600);
  return openGroup(user.id);
});
export const DELETE = route(async (req) => closeGroup((await requireUser(req)).id));
