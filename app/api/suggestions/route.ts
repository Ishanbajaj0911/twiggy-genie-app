import { requireUser, route } from "@/lib/http";
import { suggestDishes } from "@/lib/suggest";

export const GET = route(async (req) => suggestDishes(await requireUser(req)));
