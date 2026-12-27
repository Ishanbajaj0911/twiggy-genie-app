import { getMenu } from "@/lib/commerce";
import { requireUser, route } from "@/lib/http";

export const GET = route(async (req, { id }) => getMenu((await requireUser(req)).id, id));
