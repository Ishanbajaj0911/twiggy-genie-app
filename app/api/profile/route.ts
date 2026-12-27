import { profileSchema, updateProfile } from "@/lib/auth";
import { body, requireUser, route } from "@/lib/http";

export const GET = route(async (req) => {
  const { id: _, ...profile } = await requireUser(req);
  return profile;
});
export const PUT = route(async (req) => {
  const user = await requireUser(req);
  await updateProfile(user.id, await body(req, profileSchema));
});
