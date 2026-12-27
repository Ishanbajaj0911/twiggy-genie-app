"use client";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { useEffect, useState } from "react";
import { api, ApiError } from "./api";
import { VegMark } from "./icons";
import type { Cart } from "./types";

type Dish = { id: string; name: string; price: number; veg_type: string; spice_level: number; eta_minutes: number; safe_for_you?: boolean; blocked_reasons?: string[] };
type Restaurant = { id: string; name: string; cuisine: string; rating: number; travel_minutes: number; matching_dishes: number; dishes: Dish[] };
type Results = { restaurants: Restaurant[]; total_matches: number; hidden_for_safety: { allergen: number; diet: number } };

/** Search and add dishes without the AI. Unsafe dishes never reach the results. */
export function Browse({ onCart }: { onCart: (cart: Cart) => void }) {
  const [query, setQuery] = useState("");
  const [price, setPrice] = useState("");
  const [sort, setSort] = useState("rating");
  const [results, setResults] = useState<Results | null>(null);
  const [menus, setMenus] = useState<Record<string, Dish[]>>({});
  const [error, setError] = useState("");
  const [added, setAdded] = useState("");
  const [swap, setSwap] = useState<{ dish: Dish; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true; // a slow older search must not replace a newer one
    const timer = setTimeout(() => {
      const q = new URLSearchParams({ sort, limit: "12", ...(query.trim() && { query: query.trim() }), ...(price && { max_price: price }) });
      api<Results>(`/api/restaurants?${q}`).then((r) => { if (current) { setResults(r); setError(""); setAdded(""); } }, (e) => { if (current) setError(e.message); });
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [query, price, sort]);

  async function add(dish: Dish, replace_cart = false) {
    setBusy(true);
    setError("");
    setSwap(null);
    setAdded("");
    try {
      onCart(await api<Cart>("/api/cart", "POST", { dish_id: dish.id, quantity: 1, replace_cart }));
      setAdded(`${dish.name} is in your cart.`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "DIFFERENT_RESTAURANT") setSwap({ dish, message: "Your cart has food from another restaurant. Start a new cart?" });
      else setError((e as Error).message);
    } finally { setBusy(false); }
  }
  async function openMenu(id: string) {
    try { const m = await api<{ dishes: Dish[] }>(`/api/restaurants/${id}/menu`); setMenus((all) => ({ ...all, [id]: m.dishes })); } catch (e) { setError((e as Error).message); }
  }
  const hidden = results ? results.hidden_for_safety.allergen + results.hidden_for_safety.diet : 0;

  return (
    <div className="browse">
      <h1>Browse menus</h1>
      <div className="filters">
        <label className="field search">Dish, restaurant or cuisine<input type="search" value={query} maxLength={100} onChange={(e) => setQuery(e.target.value)} /></label>
        <label className="field">Price<select value={price} onChange={(e) => setPrice(e.target.value)}><option value="">Any</option><option value="150">Up to ₹150</option><option value="300">Up to ₹300</option><option value="500">Up to ₹500</option></select></label>
        <label className="field">Sort by<select value={sort} onChange={(e) => setSort(e.target.value)}><option value="rating">Rating</option><option value="eta">Fastest</option><option value="price">Price</option></select></label>
      </div>
      <div className="status">
        {swap && <Banner status="warning" role="alert" title={swap.message} endContent={<><Button label="Keep my cart" onClick={() => setSwap(null)} /><Button variant="primary" label="Start a new cart" onClick={() => add(swap.dish, true)} /></>} />}
        {error && <Banner status="error" role="alert" title={error} />}
        <p className="muted" role="status">{added || (results && `${results.total_matches} open ${results.total_matches === 1 ? "restaurant" : "restaurants"}${hidden ? `. ${hidden} dishes hidden because of your diet or allergies` : ""}`)}</p>
      </div>
      {!results && !error && [0, 1, 2].map((n) => <Skeleton key={n} index={n} height={160} radius={3} />)}
      {results?.total_matches === 0 && <EmptyState title="Nothing matches" description="Try another word or a higher price." />}
      {results?.restaurants.map((r) => {
        const menu = menus[r.id];
        return (
          <section key={r.id} className="restaurant">
            <div><h2>{r.name}</h2><p className="muted">{r.cuisine}, rated {r.rating}, {r.travel_minutes} min away</p></div>
            <ul className="items">{(menu ?? r.dishes).map((d) => (
              <li key={d.id} className={d.safe_for_you === false ? "unsafe" : ""}>
                <span>{d.name}<small><VegMark type={d.veg_type} />{d.safe_for_you === false ? `. ${d.blocked_reasons?.[0]}` : `, spice ${d.spice_level} of 5, about ${d.eta_minutes} min`}</small></span>
                <span>₹{d.price}</span>
                {d.safe_for_you === false ? <span className="muted">Blocked</span> : <Button label={`Add ${d.name}`} isDisabled={busy} onClick={() => add(d)}>Add</Button>}
              </li>
            ))}</ul>
            {!menu && <Button label={`See the full menu of ${r.name}`} onClick={() => openMenu(r.id)}>See full menu</Button>}
          </section>
        );
      })}
    </div>
  );
}
