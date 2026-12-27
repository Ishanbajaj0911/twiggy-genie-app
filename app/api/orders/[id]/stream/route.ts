import { trackOrder } from "@/lib/commerce";
import { requireUser, route } from "@/lib/http";
import { sse } from "@/lib/sse";

export const maxDuration = 60;

/** Pushes the order each time its status changes. EventSource reconnects if the host ends the stream. */
export const GET = route(async (req, { id }) => {
  const user = await requireUser(req);
  await trackOrder(user.id, id); // a wrong id gets a normal 404 before streaming starts
  return sse(async (send) => {
    let last = "";
    for (const end = Date.now() + 50_000; Date.now() < end && !req.signal.aborted; ) {
      const order = await trackOrder(user.id, id);
      if (order.status !== last) send(order);
      last = order.status;
      if (last === "DELIVERED" || last === "CANCELLED") return;
      await new Promise((r) => setTimeout(r, 2000));
    }
  });
});
