"use client";
import { Button } from "@astryxdesign/core/Button";
import { useState } from "react";
import type { Order } from "./types";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/** Orders again at today's prices. It only fills the cart; the user still confirms. */
export function PastOrders({ orders, cartFull, onReorder }: { orders: Order[]; cartFull: boolean; onReorder: (id: string) => Promise<void> }) {
  const [asking, setAsking] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (id: string) => { setAsking(""); setBusy(true); await onReorder(id); setBusy(false); };
  return (
    <section>
      <h2>Past orders</h2>
      <ul className="past-orders">{orders.map((o) => (
        <li key={o.order_id}>
          <p><strong>{o.restaurant.name}</strong><span>₹{o.total}</span></p>
          <small>{day(o.placed_at)}{o.status === "CANCELLED" ? ", cancelled" : o.status === "DELIVERED" ? ", delivered" : ""}. {o.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</small>
          {asking === o.order_id
            ? <span className="confirm" role="group" aria-label="Replace your cart?"><Button label="Keep my cart" onClick={() => setAsking("")} /><Button variant="primary" label="Replace cart" onClick={() => go(o.order_id)} /></span>
            : <Button label={`Order again from ${o.restaurant.name}`} isDisabled={busy} onClick={() => (cartFull ? setAsking(o.order_id) : void go(o.order_id))}>Order again</Button>}
        </li>
      ))}</ul>
    </section>
  );
}
