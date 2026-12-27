"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "./api";
import { ProfileFields, readProfile, type Areas, type ProfileView } from "./profile-fields";
import { ShareCart } from "./share-cart";
import { useVoice } from "./use-voice";

type Item = { dish_id: string; name: string; quantity: number; unit_price: number; line_total: number };
type Cart = { restaurant: { name: string } | null; items: Item[]; total: number; eta_minutes: number | null; budget: number; over_budget: boolean };
type Preview = { cart: Cart; delivery_address: string; second_confirmation_reasons: string[]; unverified_allergens: string[] };
type Order = { order_id: string; status: string; can_cancel: boolean; restaurant: { name: string }; total: number; timeline: { status: string; at: string }[] };
type Tool = { id: string; name: string; args: unknown; ok?: boolean; ms?: number; summary?: string };
type Entry = { role: "user" | "assistant"; text: string; tools?: Tool[]; preview?: Preview; error?: string };

const TRY = ["Something spicy under ₹300 in 30 minutes", "Get me a light lunch", "Kuch meetha chahiye, 150 ke andar", "What was my last order?"];
type Now = { city: string; weather: { temperature_c: number; raining: boolean } | null; suggestions: { dish_id: string; name: string; price: number; reason: string }[] };
const LABEL: Record<string, string> = { PLACED: "Placed", ACCEPTED: "Accepted", PREPARING: "Preparing", OUT_FOR_DELIVERY: "On the way", DELIVERED: "Delivered", CANCELLED: "Cancelled" };
const EMPTY: Cart = { restaurant: null, items: [], total: 0, eta_minutes: null, budget: 0, over_budget: false };

export function Genie({ user, areas }: { user: ProfileView; areas: Areas }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [cart, setCart] = useState<Cart>(EMPTY);
  const [order, setOrder] = useState<Order | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [showCart, setShowCart] = useState(false);
  const [now, setNow] = useState<Now | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const voice = useVoice((heard) => send(heard));

  const attempt = useCallback(async (fn: () => Promise<void>) => {
    setNotice("");
    try { await fn(); } catch (e) { setNotice((e as Error).message); }
  }, []);

  useEffect(() => {
    void attempt(async () => {
      const [history, c, o] = await Promise.all([api<{ messages: Entry[] }>("/api/chat"), api<Cart>("/api/cart"), api<{ orders: Order[] }>("/api/orders")]);
      setEntries(history.messages);
      setCart(c);
      setOrder(o.orders[0] ?? null);
    });
  }, [attempt]);

  useEffect(() => { api<Now>("/api/suggestions").then(setNow, () => {}); }, []); // a nice extra: the page works without it
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [entries, busy]);

  // Live tracking: the server pushes each status change.
  const orderId = order?.order_id;
  const finished = order?.status === "DELIVERED" || order?.status === "CANCELLED";
  useEffect(() => {
    if (!orderId || finished) return;
    const source = new EventSource(`/api/orders/${orderId}/stream`);
    source.onmessage = (e) => setOrder(JSON.parse(e.data));
    return () => source.close();
  }, [orderId, finished]);

  async function send(text: string) {
    text = text.trim();
    if (!text || busy) return;
    setBusy(true);
    setInput("");
    setNotice("");
    voice.stop();
    setEntries((all) => [...all, { role: "user", text }, { role: "assistant", text: "", tools: [] }]);
    const patch = (fn: (e: Entry) => Entry) => setEntries((all) => [...all.slice(0, -1), fn(all[all.length - 1])]);
    let reply = "";
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: text }) });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.error?.message ?? "Genie didn't answer. Try again.");
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (let r; !(r = await reader.read()).done; ) {
        buffer += r.value;
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop()!;
        for (const block of blocks) {
          const e = JSON.parse(block.slice(6));
          if (e.type === "text") { reply += e.delta; patch((m) => ({ ...m, text: m.text + e.delta })); }
          if (e.type === "tool_start") { if (reply) reply += "\n"; patch((m) => ({ ...m, text: m.text && `${m.text.trimEnd()}\n\n`, tools: [...m.tools!, { id: e.id, name: e.name, args: e.args }] })); }
          if (e.type === "tool_end") patch((m) => ({ ...m, tools: m.tools!.map((t) => (t.id === e.id ? { ...t, ...e } : t)) }));
          if (e.type === "preview") patch((m) => ({ ...m, preview: e.preview }));
          if (e.type === "cart") setCart(e.cart ?? EMPTY);
          if (e.type === "order") setOrder(e.order);
          if (e.type === "error") patch((m) => ({ ...m, error: e.message }));
        }
      }
      voice.speak(reply);
    } catch (e) {
      patch((m) => ({ ...m, error: (e as Error).message }));
    } finally {
      setBusy(false);
    }
  }

  const changeQuantity = (dish_id: string, quantity: number) => attempt(async () => {
    setCart(await api<Cart>("/api/cart", "PATCH", { dish_id, quantity }));
    setEntries((all) => all.map((e) => ({ ...e, preview: undefined }))); // earlier previews no longer match
  });
  const refreshCart = useCallback(async () => {
    setCart(await api<Cart>("/api/cart"));
    setEntries((all) => all.map((e) => ({ ...e, preview: undefined })));
  }, []);
  const count = cart.items.reduce((n, i) => n + i.quantity, 0);

  return (
    <div className="app">
      <header>
        <p className="brand">Twiggy Genie</p>
        <button className="cart-toggle" aria-expanded={showCart} onClick={() => setShowCart(!showCart)}>{showCart ? "Back to chat" : `Cart (${count})`}</button>
        <button onClick={() => dialog.current?.showModal()}>Profile and settings</button>
      </header>

      <main className={showCart ? "chat hidden-mobile" : "chat"}>
        <div className="messages" aria-live="polite">
          {!entries.length && (
            <div className="start">
              <h1>What are you hungry for?</h1>
              <div className="suggestions">{TRY.map((t) => <button key={t} onClick={() => send(t)}>{t}</button>)}</div>
              {!!now?.suggestions.length && (
                <>
                  <p>{now.weather ? `It's ${now.weather.temperature_c}°C${now.weather.raining ? " and raining" : ""} in ${now.city}. ` : ""}Ideas for right now:</p>
                  <div className="suggestions">{now.suggestions.map((s) => <button key={s.dish_id} onClick={() => send(`I'd like ${s.name}`)}>{s.name}, ₹{s.price}<small> {s.reason}</small></button>)}</div>
                </>
              )}
            </div>
          )}
          {entries.map((e, i) => {
            const latest = i === entries.length - 1;
            return (
              <article key={i} className={e.role}>
                {!!e.tools?.length && (
                  <details className="trace" open={latest && busy}>
                    <summary>{e.tools.length} {e.tools.length === 1 ? "step" : "steps"}</summary>
                    <ol>{e.tools.map((t) => (
                      <li key={t.id} className={t.ok === false ? "bad" : ""}>
                        <code>{t.name}</code> <span>{t.summary ?? "running…"}</span>
                        <details><summary>details</summary><pre>{JSON.stringify(t.args, null, 1)}{t.ms !== undefined && `\n${t.ms} ms`}</pre></details>
                      </li>
                    ))}</ol>
                  </details>
                )}
                {e.text && <p className="text">{e.text}</p>}
                {latest && busy && !e.text && <p className="thinking">Genie is on it…</p>}
                {e.error && <p className="error" role="alert">{e.error}</p>}
                {e.preview && latest && !busy && (
                  <div className="preview">
                    <strong>{e.preview.cart.restaurant?.name}</strong>
                    <ul>{e.preview.cart.items.map((x) => <li key={x.dish_id}><span>{x.quantity} × {x.name}</span><span>₹{x.line_total}</span></li>)}</ul>
                    <p className="total"><span>Total</span><span>₹{e.preview.cart.total}</span></p>
                    <p>To {e.preview.delivery_address}, about {e.preview.cart.eta_minutes} min</p>
                    {e.preview.second_confirmation_reasons.map((r) => <p key={r} className="warn">{r} Genie will ask you twice.</p>)}
                    {!!e.preview.unverified_allergens.length && <p className="warn">Restaurants don&apos;t label {e.preview.unverified_allergens.join(", ")}. Please check with them.</p>}
                    <button className="primary" onClick={() => send("yes")}>Yes, order it</button>
                  </div>
                )}
              </article>
            );
          })}
          <div ref={end} />
        </div>
        <form className="composer" onSubmit={(e: FormEvent) => { e.preventDefault(); void send(input); }}>
          <input aria-label="Message Genie" placeholder={voice.listening ? "Listening…" : "Tell Genie what you want"} value={input} maxLength={1000} onChange={(e) => setInput(e.target.value)} />
          {voice.supported && <button type="button" aria-pressed={voice.listening} onClick={voice.toggle}>{voice.listening ? "Stop" : "Speak"}</button>}
          <button className="primary" disabled={busy || !input.trim()}>Send</button>
        </form>
      </main>

      <aside className={showCart ? "" : "hidden-mobile"}>
        {notice && <p className="error" role="alert">{notice}</p>}
        <section>
          <h2>Your cart</h2>
          {cart.items.length ? (
            <>
              <p className="muted">{cart.restaurant?.name}, about {cart.eta_minutes} min</p>
              <ul className="items">{cart.items.map((x) => (
                <li key={x.dish_id}>
                  <span>{x.name}<small>₹{x.unit_price} each</small></span>
                  <span className="stepper">
                    <button aria-label={`One less ${x.name}`} disabled={busy} onClick={() => changeQuantity(x.dish_id, x.quantity - 1)}>−</button>
                    {x.quantity}
                    <button aria-label={`One more ${x.name}`} disabled={busy || x.quantity >= 20} onClick={() => changeQuantity(x.dish_id, x.quantity + 1)}>+</button>
                  </span>
                  <span>₹{x.line_total}</span>
                </li>
              ))}</ul>
              <p className="total"><span>Total</span><span>₹{cart.total}</span></p>
              {cart.over_budget && <p className="warn">Above your usual ₹{cart.budget}</p>}
              <button className="primary" disabled={busy} onClick={() => { setShowCart(false); void send("Show me the order preview"); }}>Review order</button>
              <ShareCart onChange={refreshCart} />
            </>
          ) : <p className="muted">Nothing here yet. Tell Genie what you feel like.</p>}
        </section>
        {order && (
          <section>
            <h2>{finished ? "Last order" : "Your order"}</h2>
            <p className="muted">{order.restaurant.name}, ₹{order.total}</p>
            {order.status === "CANCELLED" ? <p>Cancelled</p> : (
              <ol className="timeline">{order.timeline.map((t, i) => {
                const now = order.timeline.findIndex((s) => s.status === order.status);
                return <li key={t.status} className={i < now ? "past" : i === now ? "now" : ""} aria-current={i === now ? "step" : undefined}>{LABEL[t.status]}</li>;
              })}</ol>
            )}
            {order.can_cancel && <button onClick={() => attempt(async () => setOrder(await api<Order>(`/api/orders/${order.order_id}/cancel`, "POST")))}>Cancel order</button>}
          </section>
        )}
      </aside>

      <Settings dialog={dialog} user={user} areas={areas} voice={voice} />
    </div>
  );
}

function Settings({ dialog, user, areas, voice }: { dialog: React.RefObject<HTMLDialogElement | null>; user: ProfileView; areas: Areas; voice: ReturnType<typeof useVoice> }) {
  const [error, setError] = useState("");
  const [token, setToken] = useState("");
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(location.origin), []); // unknown while rendering on the server
  const act = async (fn: () => Promise<unknown>, reload = true) => {
    setError("");
    try { await fn(); if (reload) location.reload(); } catch (e) { setError((e as Error).message); }
  };
  return (
    <dialog ref={dialog} aria-label="Profile and settings">
      <div className="dialog-head"><h2>Profile and settings</h2><button onClick={() => dialog.current?.close()}>Close</button></div>
      {error && <p className="error" role="alert">{error}</p>}
      <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void act(() => api("/api/profile", "PUT", readProfile(f))); }}>
        <ProfileFields areas={areas} value={user} />
        <button className="primary">Save profile</button>
      </form>
      <section>
        <h3>Use Twiggy from another assistant</h3>
        <p>Add this server to Claude, Cursor or MCP Inspector (Streamable HTTP) with your personal token.</p>
        <p><code>{origin}/mcp</code></p>
        {token ? <p>Your token, shown once. Anyone who has it can order as you.<code className="token">{token}</code></p>
          : <button onClick={() => act(async () => setToken((await api<{ token: string }>("/api/mcp-token", "POST")).token), false)}>Create a token</button>}
      </section>
      <section className="actions">
        {voice.supported && <button aria-pressed={voice.aloud} onClick={voice.toggleAloud}>{voice.aloud ? "Stop reading replies aloud" : "Read replies aloud"}</button>}
        <button onClick={() => act(() => api("/api/chat", "DELETE"))}>Clear chat</button>
        <button onClick={() => act(() => api("/api/auth/logout", "POST"))}>Log out</button>
      </section>
    </dialog>
  );
}
