import { createHash, randomBytes } from "node:crypto";
import { addToCart, getMenu, viewCart } from "./commerce";
import { getDb } from "./db";
import { AppError } from "./errors";

const LINK_HOURS = 3;
const MAX_ADDITIONS = 30;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Starts a group order and returns the secret for its link. A new link replaces the old one. */
export async function openGroup(hostId: string) {
  if (!(await viewCart(hostId)).restaurant) throw new AppError("CART_EMPTY", "Add a dish first, so friends know which restaurant you're ordering from.", 409);
  const token = randomBytes(18).toString("base64url");
  await (await getDb()).tx(async (db) => {
    await db.query("DELETE FROM group_links WHERE host_id=$1", [hostId]);
    await db.query("INSERT INTO group_links VALUES ($1, $2, now() + $3 * interval '1 hour')", [hostId, sha256(token), LINK_HOURS]);
  });
  return { token };
}

export async function closeGroup(hostId: string) {
  await (await getDb()).query("DELETE FROM group_links WHERE host_id=$1", [hostId]);
}

async function additions(hostId: string) {
  return (await getDb()).query<{ guest: string; name: string; quantity: number }>(
    "SELECT a.guest, d.name, a.quantity FROM group_additions a JOIN dishes d ON d.id = a.dish_id WHERE a.host_id=$1 ORDER BY a.id", [hostId]);
}

/** What the host sees: whether the link is live and who added what. */
export async function hostView(hostId: string) {
  const [link] = await (await getDb()).query("SELECT 1 FROM group_links WHERE host_id=$1 AND expires_at > now()", [hostId]);
  return { active: !!link, added: await additions(hostId) };
}

async function hostOf(token: string): Promise<string> {
  const [link] = await (await getDb()).query<{ host_id: string }>("SELECT host_id FROM group_links WHERE token_hash=$1 AND expires_at > now()", [sha256(token)]);
  if (!link) throw new AppError("GROUP_CLOSED", "This group order has ended. Ask your friend for a new link.", 404);
  return link.host_id;
}

/** What friends see. Nothing personal about the host: no email, address, budget, diet or allergies. */
export async function guestView(token: string) {
  const hostId = await hostOf(token);
  const cart = await viewCart(hostId);
  const menu = cart.restaurant ? (await getMenu(hostId, cart.restaurant.id)).dishes.filter((d) => d.safe_for_you) : [];
  return {
    restaurant: cart.restaurant?.name ?? null, total: cart.total,
    items: cart.items.map((i) => ({ dish_id: i.dish_id, name: i.name, quantity: i.quantity, line_total: i.line_total })),
    menu: menu.map((d) => ({ id: d.id, name: d.name, price: d.price, veg_type: d.veg_type, spice_level: d.spice_level, allergens: d.allergens })),
    added: await additions(hostId),
  };
}

/** Adds through the host's normal cart rules. The cart changes, so any earlier preview stops being valid. */
export async function addAsGuest(token: string, a: { guest: string; dish_id: string; quantity: number }) {
  const hostId = await hostOf(token);
  if (!(await viewCart(hostId)).restaurant) throw new AppError("CART_EMPTY", "The cart is empty right now. Ask your friend to pick a restaurant.", 409);
  if ((await additions(hostId)).length >= MAX_ADDITIONS) throw new AppError("GROUP_FULL", "This group order has reached its limit.", 409);
  try {
    await addToCart(hostId, { dish_id: a.dish_id, quantity: a.quantity });
  } catch (e) {
    // The usual message names the allergy or diet, which is the host's private information.
    if (e instanceof AppError && e.status === 422) throw new AppError("NOT_AVAILABLE", "This dish isn't available for this group order.", 422);
    throw e;
  }
  await (await getDb()).query("INSERT INTO group_additions (host_id, guest, dish_id, quantity) VALUES ($1, $2, $3, $4)", [hostId, a.guest, a.dish_id, a.quantity]);
  return guestView(token);
}
