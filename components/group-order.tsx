"use client";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { Brand, VegMark } from "./icons";

type Group = {
  restaurant: string | null; total: number;
  items: { dish_id: string; name: string; quantity: number; line_total: number }[];
  menu: { id: string; name: string; price: number; veg_type: string; spice_level: number; allergens: string[] }[];
  added: { guest: string; name: string; quantity: number }[];
};

/** The page friends open from a shared link. No account needed. */
export function GroupOrder({ token }: { token: string }) {
  const [group, setGroup] = useState<Group | null>(null);
  const [guest, setGuest] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setGroup(await api<Group>(`/api/group/${token}`)); setError(""); } catch (e) { setGroup(null); setError((e as Error).message); }
  }, [token]);
  useEffect(() => {
    void load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [load]);

  async function add(dish: Group["menu"][number]) {
    if (!guest.trim()) return setNotice("Enter your name first, so your friend knows who added it.");
    setBusy(true);
    try {
      setGroup(await api<Group>(`/api/group/${token}`, "POST", { guest, dish_id: dish.id, quantity: 1 }));
      setNotice(`Added ${dish.name}.`);
    } catch (e) { setNotice((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <main className="group">
      <Brand />
      {error && <Banner status="error" role="alert" title={error} />}
      {!group && !error && <p className="muted">Loading the group order…</p>}
      {group && (
        <>
          <h1>{group.restaurant ? `Add your food from ${group.restaurant}` : "Waiting for your friend to pick a restaurant"}</h1>
          <label className="field">Your name<input value={guest} maxLength={30} autoComplete="given-name" onChange={(e) => setGuest(e.target.value)} /></label>
          <p aria-live="polite" className={notice ? "warn" : "empty-note"}>{notice}</p>
          <div className="group-columns">
            <ul className="items">{group.menu.map((d) => (
              <li key={d.id}>
                <span>{d.name}<small><VegMark type={d.veg_type} />, spice {d.spice_level} of 5{d.allergens.length ? `, contains ${d.allergens.join(", ").replaceAll("_", " ")}` : ""}</small></span>
                <span>₹{d.price}</span>
                <Button label={`Add ${d.name}`} isDisabled={busy} onClick={() => add(d)}>Add</Button>
              </li>
            ))}</ul>
            <section>
              <h2>Cart so far</h2>
              <ul>{group.items.map((i) => <li key={i.dish_id}>{i.quantity} × {i.name}, ₹{i.line_total}</li>)}</ul>
              <p className="total"><span>Total</span><span>₹{group.total}</span></p>
              {!!group.added.length && <p className="muted">{group.added.map((a) => `${a.guest} added ${a.name}`).join(". ")}.</p>}
              <p className="muted">Your friend checks everything and places the order.</p>
            </section>
          </div>
        </>
      )}
    </main>
  );
}
