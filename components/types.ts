export type Item = { dish_id: string; name: string; quantity: number; unit_price: number; line_total: number };
export type Cart = { restaurant: { id: string; name: string } | null; items: Item[]; total: number; eta_minutes: number | null; budget: number; over_budget: boolean };
export type Preview = { confirmation_id: string; cart: Cart; delivery_address: string; second_confirmation_reasons: string[]; unverified_allergens: string[] };
export type Order = {
  order_id: string; status: string; can_cancel: boolean; restaurant: { name: string }; total: number; placed_at: string;
  items: { dish_id: string; name: string; quantity: number }[]; timeline: { status: string; at: string }[];
};
