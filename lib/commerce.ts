import { createHash, randomBytes } from "node:crypto";
import type { User } from "./auth";
import { getDb, type Db } from "./db";
import { AppError } from "./errors";
import { travelMinutes } from "./geo";
import { checkDish, secondConfirmationReasons, unverifiedAllergens } from "./guardrails";
import { canCancel, STATUS_TEXT, statusAt, timeline } from "./order-status";

const CONFIRMATION_MINUTES = 10;
const MAX_QUANTITY = 20;

type DishRow = {
  id: string; restaurant_id: string; name: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean;
  spice_level: number; allergens: string[]; price: number; prep_minutes: number; rating: number;
};
type RestaurantRow = {
  id: string; name: string; city: string; cuisine: string; lat: number; lng: number;
  rating: number; open_hours: string; is_open: boolean; price_band: number;
};
// Deliberately excludes description_untrusted.
const R_COLUMNS = "id, name, city, cuisine, lat, lng, rating, open_hours, is_open, price_band";

const publicRestaurant = (r: RestaurantRow, user: User) => ({
  id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, rating: r.rating,
  price_band: r.price_band, open_hours: r.open_hours, is_open: r.is_open, travel_minutes: travelMinutes(r, user),
});
const publicDish = (d: DishRow, travel: number) => ({
  id: d.id, name: d.name, price: d.price, veg_type: d.veg_type, jain_friendly: d.jain_friendly,
  spice_level: d.spice_level, allergens: d.allergens, rating: d.rating, eta_minutes: d.prep_minutes + travel,
});

/** Always read the profile fresh: a cached one could miss an allergen the user just added. */
async function loadUser(db: Db, id: string): Promise<User> {
  const [u] = await db.query<User>("SELECT id, email, diet, allergens, budget, city, address, lat, lng FROM users WHERE id=$1", [id]);
  if (!u) throw new AppError("UNAUTHORIZED", "User not found.", 401);
  return u;
}

export const getUser = async (id: string) => loadUser(await getDb(), id);

async function loadRestaurant(db: Db, id: string): Promise<RestaurantRow> {
  const [r] = await db.query<RestaurantRow>(`SELECT ${R_COLUMNS} FROM restaurants WHERE id=$1`, [id]);
  if (!r) throw new AppError("RESTAURANT_NOT_FOUND", `No restaurant with id ${id}.`, 404);
  return r;
}

function assertCanDeliver(r: RestaurantRow, user: User) {
  if (!r.is_open) throw new AppError("RESTAURANT_CLOSED", `${r.name} is closed and can't take orders.`, 409);
  if (r.city !== user.city) throw new AppError("OUT_OF_AREA", `${r.name} is in ${r.city} and can't deliver to ${user.city}.`, 409);
}

// ---------- Search and menus ----------

export type SearchFilters = {
  query?: string; cuisine?: string; veg_only?: boolean; max_price?: number; min_rating?: number;
  max_eta_minutes?: number; min_spice?: number; max_spice?: number; exclude_allergens?: string[];
  sort?: "rating" | "eta" | "price"; limit?: number;
};

/** Finds open restaurants in the user's city with dishes that match and are safe for this user. */
export async function searchRestaurants(userId: string, f: SearchFilters) {
  const db = await getDb();
  const user = await loadUser(db, userId);
  const restaurants = await db.query<RestaurantRow>(`SELECT ${R_COLUMNS} FROM restaurants WHERE city=$1`, [user.city]);
  const dishes = await db.query<DishRow>("SELECT d.* FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE r.city=$1", [user.city]);
  const byRestaurant = Map.groupBy(dishes, (d) => d.restaurant_id);
  const words = (f.query ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));
  const profile = { ...user, allergens: [...user.allergens, ...(f.exclude_allergens ?? [])] };

  const hidden = { allergen: 0, diet: 0 };
  const closed: string[] = [];
  const matches = [];
  for (const r of restaurants) {
    if (f.cuisine && !r.cuisine.toLowerCase().includes(f.cuisine.toLowerCase().replace(/s$/, ""))) continue;
    if (f.min_rating && r.rating < f.min_rating) continue;
    const travel = travelMinutes(r, user);
    const found = (byRestaurant.get(r.id) ?? []).filter((d) => {
      const text = `${d.name} ${r.name} ${r.cuisine}`.toLowerCase();
      return words.every((w) => text.includes(w)) &&
        (!f.veg_only || d.veg_type === "veg") &&
        (f.max_price === undefined || d.price <= f.max_price) &&
        (f.max_eta_minutes === undefined || d.prep_minutes + travel <= f.max_eta_minutes) &&
        (f.min_spice === undefined || d.spice_level >= f.min_spice) &&
        (f.max_spice === undefined || d.spice_level <= f.max_spice);
    });
    if (!found.length) continue;
    if (!r.is_open) { closed.push(r.name); continue; }
    const safe = found.filter((d) => {
      const v = checkDish(profile, d);
      if (v.some((x) => x.code === "ALLERGEN_BLOCKED")) hidden.allergen++;
      else if (v.length) hidden.diet++;
      return !v.length;
    });
    if (!safe.length) continue;
    const by = { rating: (d: DishRow) => -d.rating, eta: (d: DishRow) => d.prep_minutes, price: (d: DishRow) => d.price }[f.sort ?? "rating"];
    safe.sort((a, b) => by(a) - by(b) || a.price - b.price);
    matches.push({ ...publicRestaurant(r, user), matching_dishes: safe.length, dishes: safe.slice(0, 4).map((d) => publicDish(d, travel)) });
  }
  type M = (typeof matches)[number];
  const key = {
    rating: (m: M) => -m.rating,
    eta: (m: M) => m.dishes[0].eta_minutes,
    price: (m: M) => m.dishes[0].price,
  }[f.sort ?? "rating"];
  matches.sort((a, b) => key(a) - key(b));

  let note = `${matches.length} open restaurant(s) in ${user.city} match.`;
  if (!matches.length) {
    note = hidden.allergen || hidden.diet
      ? "Everything that matched is unsafe for this user. Say why, then offer something different."
      : "Nothing matches. Say so plainly, then offer to relax a filter or try something similar.";
  }
  return { restaurants: matches.slice(0, f.limit ?? 6), total_matches: matches.length, hidden_for_safety: hidden, closed_matches: closed, note };
}

export async function getMenu(userId: string, restaurantId: string) {
  const db = await getDb();
  const user = await loadUser(db, userId);
  const r = await loadRestaurant(db, restaurantId);
  const restaurant = publicRestaurant(r, user);
  const dishes = await db.query<DishRow>("SELECT * FROM dishes WHERE restaurant_id=$1 ORDER BY id", [restaurantId]);
  return {
    restaurant,
    dishes: dishes.map((d) => {
      const v = checkDish(user, d);
      return { ...publicDish(d, restaurant.travel_minutes), safe_for_you: !v.length, blocked_reasons: v.map((x) => x.message) };
    }),
  };
}

// ---------- Cart ----------

async function readCart(db: Db, user: User) {
  const rows = await db.query<DishRow & { quantity: number }>(
    "SELECT d.*, c.quantity FROM cart_items c JOIN dishes d ON d.id = c.dish_id WHERE c.user_id=$1 ORDER BY d.id",
    [user.id],
  );
  const restaurant = rows[0] ? await loadRestaurant(db, rows[0].restaurant_id) : null;
  const travel = restaurant ? travelMinutes(restaurant, user) : 0;
  const prep = Math.max(0, ...rows.map((d) => d.prep_minutes));
  const total = rows.reduce((s, d) => s + d.price * d.quantity, 0);
  return { rows, restaurant, travel, prep, total };
}
type Cart = Awaited<ReturnType<typeof readCart>>;

const publicCart = (c: Cart, user: User) => ({
  restaurant: c.restaurant && { id: c.restaurant.id, name: c.restaurant.name },
  items: c.rows.map((d) => ({
    dish_id: d.id, name: d.name, quantity: d.quantity, unit_price: d.price, line_total: d.price * d.quantity,
    spice_level: d.spice_level, veg_type: d.veg_type, allergens: d.allergens,
  })),
  total: c.total,
  eta_minutes: c.rows.length ? c.prep + c.travel : null,
  budget: user.budget,
  over_budget: c.total > user.budget,
});

export async function viewCart(userId: string) {
  const db = await getDb();
  const user = await loadUser(db, userId);
  return publicCart(await readCart(db, user), user);
}

/** Takes a row lock so parallel calls for one user can't interleave. */
async function lockCart(db: Db, userId: string) {
  await db.query("INSERT INTO carts (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [userId]);
  await db.query("SELECT 1 FROM carts WHERE user_id=$1 FOR UPDATE", [userId]);
}

/** Throwing inside the transaction undoes the change, so a refused dish never stays in the cart. */
function withinLimit(cart: Cart, maxTotal?: number) {
  if (maxTotal !== undefined && cart.total > maxTotal) {
    throw new AppError("OVER_LIMIT", `Not changed: the cart would cost ₹${cart.total}, above the ₹${maxTotal} limit the user set. Find something cheaper, or ask the user if they want to raise the limit. For a swap, remove the old dish first.`, 422);
  }
  return cart;
}

export async function addToCart(userId: string, a: { dish_id: string; quantity: number; replace_cart?: boolean; max_total?: number }) {
  return (await getDb()).tx(async (db) => {
    await lockCart(db, userId);
    const user = await loadUser(db, userId);
    const [dish] = await db.query<DishRow>("SELECT * FROM dishes WHERE id=$1", [a.dish_id]);
    if (!dish) throw new AppError("DISH_NOT_FOUND", `No dish with id ${a.dish_id}. Use an id from search_restaurants or get_menu.`, 404);
    const restaurant = await loadRestaurant(db, dish.restaurant_id);
    const [bad] = checkDish(user, dish);
    if (bad) throw new AppError(bad.code, bad.message, 422);
    assertCanDeliver(restaurant, user);

    const cart = await readCart(db, user);
    if (cart.restaurant && cart.restaurant.id !== restaurant.id) {
      if (!a.replace_cart) {
        throw new AppError("DIFFERENT_RESTAURANT", `The cart has items from ${cart.restaurant.name}. An order can only come from one restaurant. Ask the user before replacing the cart.`, 409);
      }
      await db.query("DELETE FROM cart_items WHERE user_id=$1", [userId]);
    }
    const already = cart.restaurant?.id === restaurant.id ? (cart.rows.find((d) => d.id === dish.id)?.quantity ?? 0) : 0;
    if (already + a.quantity > MAX_QUANTITY) throw new AppError("QUANTITY_LIMIT", `You can order at most ${MAX_QUANTITY} of one dish.`);
    await db.query("UPDATE carts SET restaurant_id=$2 WHERE user_id=$1", [userId, restaurant.id]);
    await db.query(
      `INSERT INTO cart_items VALUES ($1, $2, $3)
       ON CONFLICT (user_id, dish_id) DO UPDATE SET quantity = cart_items.quantity + excluded.quantity`,
      [userId, dish.id, a.quantity],
    );
    return publicCart(withinLimit(await readCart(db, user), a.max_total), user);
  });
}

/** Sets an exact quantity; 0 removes the dish. */
export async function updateCartItem(userId: string, a: { dish_id: string; quantity: number; max_total?: number }) {
  return (await getDb()).tx(async (db) => {
    await lockCart(db, userId);
    const user = await loadUser(db, userId);
    const rows = a.quantity
      ? await db.query("UPDATE cart_items SET quantity=$3 WHERE user_id=$1 AND dish_id=$2 RETURNING 1", [userId, a.dish_id, a.quantity])
      : await db.query("DELETE FROM cart_items WHERE user_id=$1 AND dish_id=$2 RETURNING 1", [userId, a.dish_id]);
    if (!rows.length) throw new AppError("NOT_IN_CART", `Dish ${a.dish_id} is not in the cart.`, 404);
    return publicCart(withinLimit(await readCart(db, user), a.quantity ? a.max_total : undefined), user); // removing is always fine
  });
}

// ---------- Preview, confirm, place ----------

const hashCart = (c: Cart, user: User) =>
  createHash("sha256").update(JSON.stringify([c.rows.map((d) => [d.id, d.quantity, d.price]), user.address, user.lat, user.lng])).digest("hex");

/** Runs at preview and again at placement: the profile, menu or opening state may have changed in between. */
function assertOrderable(c: Cart, user: User) {
  if (!c.restaurant) throw new AppError("CART_EMPTY", "The cart is empty.", 409);
  assertCanDeliver(c.restaurant, user);
  for (const d of c.rows) {
    const [bad] = checkDish(user, d);
    if (bad) throw new AppError(bad.code, `${bad.message} Remove it before ordering.`, 422);
  }
}

async function createConfirmation(db: Db, user: User, cartHash: string, stage: 1 | 2) {
  const id = `cnf_${randomBytes(18).toString("base64url")}`;
  const [row] = await db.query<{ expires_at: Date }>(
    "INSERT INTO confirmations (id, user_id, cart_hash, stage, expires_at) VALUES ($1, $2, $3, $4, now() + $5 * interval '1 minute') RETURNING expires_at",
    [id, user.id, cartHash, stage, CONFIRMATION_MINUTES],
  );
  return { confirmation_id: id, expires_at: row.expires_at.toISOString() };
}

export async function previewOrder(userId: string) {
  return (await getDb()).tx(async (db) => {
    await lockCart(db, userId);
    const user = await loadUser(db, userId);
    const cart = await readCart(db, user);
    assertOrderable(cart, user);
    const reasons = secondConfirmationReasons(cart.total, user.budget);
    return {
      ...(await createConfirmation(db, user, hashCart(cart, user), 1)),
      cart: publicCart(cart, user),
      delivery_address: user.address,
      requires_second_confirmation: reasons.length > 0,
      second_confirmation_reasons: reasons,
      unverified_allergens: unverifiedAllergens(user.allergens),
      next_step: "Show this preview to the user and wait for an explicit yes before calling place_order.",
    };
  });
}

export async function placeOrder(userId: string, confirmationId: string) {
  const result = await (await getDb()).tx(async (db) => {
    await lockCart(db, userId);
    const user = await loadUser(db, userId);
    const [c] = await db.query<{ cart_hash: string; stage: number; used: boolean; expired: boolean }>(
      "SELECT cart_hash, stage, used_at IS NOT NULL AS used, expires_at <= now() AS expired FROM confirmations WHERE id=$1 AND user_id=$2 FOR UPDATE",
      [confirmationId, userId],
    );
    if (!c) throw new AppError("INVALID_CONFIRMATION", "That confirmation id is not valid. Call preview_order first.", 403);
    if (c.used) throw new AppError("CONFIRMATION_USED", "That confirmation id was already used. Call preview_order again.", 409);
    if (c.expired) throw new AppError("CONFIRMATION_EXPIRED", "That confirmation id has expired. Call preview_order again.", 409);
    const cart = await readCart(db, user);
    assertOrderable(cart, user);
    const hash = hashCart(cart, user);
    if (hash !== c.cart_hash) throw new AppError("CART_CHANGED", "The cart or address changed after the preview. Call preview_order again.", 409);
    await db.query("UPDATE confirmations SET used_at=now() WHERE id=$1", [confirmationId]);

    const reasons = secondConfirmationReasons(cart.total, user.budget);
    if (reasons.length && c.stage === 1) return { again: { ...(await createConfirmation(db, user, hash, 2)), reasons } };

    const id = `ord_${randomBytes(9).toString("base64url")}`;
    await db.query(
      "INSERT INTO orders (id, user_id, confirmation_id, restaurant_id, address, total, prep_minutes, travel_minutes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      [id, userId, confirmationId, cart.restaurant!.id, user.address, cart.total, cart.prep, cart.travel],
    );
    for (const d of cart.rows) await db.query("INSERT INTO order_items VALUES ($1,$2,$3,$4,$5)", [id, d.id, d.name, d.price, d.quantity]);
    await db.query("DELETE FROM cart_items WHERE user_id=$1", [userId]);
    await db.query("UPDATE carts SET restaurant_id=NULL WHERE user_id=$1", [userId]);
    await db.query("DELETE FROM group_links WHERE host_id=$1", [userId]); // friends can't add to a finished order
    return { id };
  });
  // Thrown outside the transaction so the stage 2 confirmation is saved.
  if (result.again) {
    const { reasons, ...confirmation } = result.again;
    throw new AppError(
      "SECOND_CONFIRMATION_REQUIRED",
      `Order NOT placed. ${reasons.join(" ")} Ask the user again, and only if they say yes call place_order with the new confirmation_id.`,
      409, confirmation,
    );
  }
  return trackOrder(userId, result.id);
}

// ---------- Orders ----------

type OrderRow = {
  id: string; restaurant_id: string; restaurant_name: string; address: string; total: number;
  prep_minutes: number; travel_minutes: number; placed_at: Date; cancelled_at: Date | null;
};
const ORDER_SQL = "SELECT o.*, r.name AS restaurant_name FROM orders o JOIN restaurants r ON r.id = o.restaurant_id WHERE o.user_id=$1";

async function publicOrder(db: Db, o: OrderRow) {
  const items = await db.query<{ dish_id: string; name: string; unit_price: number; quantity: number }>(
    "SELECT dish_id, name, unit_price, quantity FROM order_items WHERE order_id=$1 ORDER BY dish_id", [o.id]);
  const status = statusAt(o);
  return {
    order_id: o.id, status, status_text: STATUS_TEXT[status], can_cancel: canCancel(status),
    restaurant: { id: o.restaurant_id, name: o.restaurant_name }, items, total: o.total, delivery_address: o.address,
    eta_minutes: o.prep_minutes + o.travel_minutes, placed_at: o.placed_at.toISOString(),
    timeline: o.cancelled_at
      ? [{ status: "PLACED", at: o.placed_at.toISOString(), done: true }, { status: "CANCELLED", at: o.cancelled_at.toISOString(), done: true }]
      : timeline(o).map((s) => ({ status: s.status, at: s.at.toISOString(), done: s.at <= new Date() })),
  };
}

/** Without an id, returns the user's latest order. */
export async function trackOrder(userId: string, orderId?: string) {
  const db = await getDb();
  const [o] = await db.query<OrderRow>(`${ORDER_SQL} AND ($2::text IS NULL OR o.id=$2) ORDER BY o.placed_at DESC LIMIT 1`, [userId, orderId ?? null]);
  if (!o) throw new AppError("ORDER_NOT_FOUND", orderId ? `You have no order ${orderId}.` : "You have no orders yet.", 404);
  return publicOrder(db, o);
}

export async function recentOrders(userId: string, limit = 5) {
  const db = await getDb();
  const rows = await db.query<OrderRow>(`${ORDER_SQL} ORDER BY o.placed_at DESC LIMIT $2`, [userId, limit]);
  return { orders: await Promise.all(rows.map((o) => publicOrder(db, o))) };
}

/** Refills the cart from a past order at today's prices. Dishes that are gone or no longer safe are left out and named. */
export async function reorder(userId: string, orderId: string, replaceCart: boolean) {
  return (await getDb()).tx(async (db) => {
    await lockCart(db, userId);
    const user = await loadUser(db, userId);
    const [order] = await db.query<{ restaurant_id: string }>("SELECT restaurant_id FROM orders WHERE user_id=$1 AND id=$2", [userId, orderId]);
    if (!order) throw new AppError("ORDER_NOT_FOUND", `You have no order ${orderId}.`, 404);
    const [inCart] = await db.query("SELECT 1 FROM cart_items WHERE user_id=$1 LIMIT 1", [userId]);
    if (inCart && !replaceCart) throw new AppError("CART_NOT_EMPTY", "Your cart already has food in it.", 409);
    assertCanDeliver(await loadRestaurant(db, order.restaurant_id), user);
    const items = await db.query<{ dish_id: string; name: string; quantity: number }>("SELECT dish_id, name, quantity FROM order_items WHERE order_id=$1", [orderId]);
    const dishes = await db.query<DishRow>("SELECT * FROM dishes WHERE restaurant_id=$1", [order.restaurant_id]);
    const canOrder = (id: string) => dishes.some((d) => d.id === id && !checkDish(user, d).length);
    const available = items.filter((i) => canOrder(i.dish_id));
    if (!available.length) throw new AppError("NOT_AVAILABLE", "None of those dishes are available and safe for you now.", 409);
    await db.query("DELETE FROM cart_items WHERE user_id=$1", [userId]);
    await db.query("UPDATE carts SET restaurant_id=$2 WHERE user_id=$1", [userId, order.restaurant_id]);
    for (const i of available) await db.query("INSERT INTO cart_items VALUES ($1, $2, $3)", [userId, i.dish_id, i.quantity]);
    return { ...publicCart(await readCart(db, user), user), left_out: items.filter((i) => !canOrder(i.dish_id)).map((i) => i.name) };
  });
}

export async function cancelOrder(userId: string, orderId: string) {
  await (await getDb()).tx(async (db) => {
    const [o] = await db.query<OrderRow>("SELECT * FROM orders WHERE user_id=$1 AND id=$2 FOR UPDATE", [userId, orderId]);
    if (!o) throw new AppError("ORDER_NOT_FOUND", `You have no order ${orderId}.`, 404);
    const status = statusAt(o);
    if (!canCancel(status)) throw new AppError("CANNOT_CANCEL", `This order is ${status.replaceAll("_", " ").toLowerCase()} and can't be cancelled.`, 409);
    await db.query("UPDATE orders SET cancelled_at=now() WHERE id=$1", [orderId]);
  });
  return trackOrder(userId, orderId);
}
