/**
 * Order simulator. Status is a pure function of time since the order was placed, so it needs no
 * background worker (serverless hosts have none) and every reader always sees the same state.
 */
export const STATUSES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type OrderStatus = (typeof STATUSES)[number] | "CANCELLED";

const ACCEPT_AFTER = 15; // real seconds
const PREPARE_AFTER = 60; // also the window in which an order can be cancelled
const SECONDS_PER_MINUTE = 3; // simulated kitchen and travel minutes run 20x faster than real ones

type Timing = { placed_at: Date; prep_minutes: number; travel_minutes: number; cancelled_at: Date | null };

export function timeline(o: Timing) {
  const out = PREPARE_AFTER + o.prep_minutes * SECONDS_PER_MINUTE;
  const at = [0, ACCEPT_AFTER, PREPARE_AFTER, out, out + o.travel_minutes * SECONDS_PER_MINUTE];
  return STATUSES.map((status, i) => ({ status, at: new Date(o.placed_at.getTime() + at[i] * 1000) }));
}

export function statusAt(o: Timing, now = new Date()): OrderStatus {
  if (o.cancelled_at) return "CANCELLED";
  return timeline(o).findLast((s) => s.at <= now)?.status ?? "PLACED";
}

/** Said in words, because models misread a timeline that includes steps still to come. */
export const STATUS_TEXT: Record<OrderStatus, string> = {
  PLACED: "Placed. Waiting for the restaurant to accept it. Not delivered yet.",
  ACCEPTED: "Accepted by the restaurant. Not delivered yet.",
  PREPARING: "The restaurant is preparing the food. Not delivered yet.",
  OUT_FOR_DELIVERY: "Out for delivery. Not delivered yet.",
  DELIVERED: "Delivered.",
  CANCELLED: "Cancelled.",
};

export const canCancel = (s: OrderStatus) => s === "PLACED" || s === "ACCEPTED";
