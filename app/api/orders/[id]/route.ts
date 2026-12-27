import { trackOrder } from "@/lib/commerce";
import { requireUser, route } from "@/lib/http";

export const GET = route(async (req, { id }) => trackOrder((await requireUser(req)).id, id));
