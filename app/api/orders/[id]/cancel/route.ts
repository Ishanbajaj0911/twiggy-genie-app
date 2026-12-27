import { cancelOrder } from "@/lib/commerce";
import { requireUser, route } from "@/lib/http";

export const POST = route(async (req, { id }) => cancelOrder((await requireUser(req)).id, id));
