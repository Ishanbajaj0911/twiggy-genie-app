"use client";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api";
import type { Order, Preview } from "./types";

/** What the user is about to order. Shown in the chat and at checkout. */
export function OrderSummary({ preview: p }: { preview: Preview }) {
  return (
    <>
      <div><h2>Check your order</h2><p className="muted">{p.cart.restaurant?.name}, about {p.cart.eta_minutes} min</p></div>
      <ul>{p.cart.items.map((x) => <li key={x.dish_id}><span>{x.quantity} × {x.name}</span><span>₹{x.line_total}</span></li>)}</ul>
      <p className="total"><span>Total</span><span>₹{p.cart.total}</span></p>
      <p className="muted">Delivering to {p.delivery_address}</p>
      {!!p.unverified_allergens.length && <p className="warn">Restaurants don&apos;t label {p.unverified_allergens.join(", ")}. Please check with them.</p>}
    </>
  );
}

/** Checkout without the AI. The server still enforces every rule, including the second yes for large orders. */
export function Checkout({ onClose, onPlaced }: { onClose: () => void; onPlaced: (order: Order) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirmation, setConfirmation] = useState(""); // the id the user's next yes will approve
  const [again, setAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
    api<Preview>("/api/orders/preview", "POST").then((p) => { setPreview(p); setConfirmation(p.confirmation_id); }, (e) => setError(e.message));
  }, []);

  async function order() {
    setBusy(true);
    setError("");
    try {
      onPlaced(await api<Order>("/api/orders", "POST", { confirmation_id: confirmation }));
    } catch (e) {
      const next = e instanceof ApiError && e.code === "SECOND_CONFIRMATION_REQUIRED" ? e.details.confirmation_id : null;
      if (typeof next === "string") { setConfirmation(next); setAgain(true); }
      else { setError((e as Error).message); setConfirmation(""); } // that yes is spent: close and review again
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="checkout" aria-label="Check your order" onClose={onClose}>
      {!preview && !error && <p className="muted" role="status">Checking your order…</p>}
      {preview && <OrderSummary preview={preview} />}
      {again && preview?.second_confirmation_reasons.map((r) => <Banner key={r} status="warning" role="alert" title={`${r} Order anyway?`} />)}
      {error && <Banner status="error" role="alert" title={error} />}
      <div className="actions">
        <Button label={confirmation ? "Not yet" : "Close"} isDisabled={busy} onClick={() => dialog.current?.close()} />
        {confirmation && <Button key={String(again)} variant="primary" isLoading={busy} label={again ? "Yes, order anyway" : "Yes, order it"} onClick={order} />}
      </div>
    </dialog>
  );
}
