"use client";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Step, Stepper } from "@astryxdesign/core/Stepper";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "./api";
import { Browse } from "./browse";
import { Checkout, OrderSummary } from "./checkout";
import { Brand, Icon } from "./icons";
import { PastOrders } from "./past-orders";
import { ProfileFields, readProfile, type Areas, type ProfileView } from "./profile-fields";
import { ShareCart } from "./share-cart";
import type { Cart, Order, Preview } from "./types";
import { useVoice } from "./use-voice";

type Tool = { id: string; name: string; args: unknown; ok?: boolean; ms?: number; summary?: string };
type Entry = { role: "user" | "assistant"; text: string; tools?: Tool[]; preview?: Preview; error?: string };

const TRY = ["Something spicy under ₹300 in 30 minutes", "Something light and healthy", "Kuch meetha chahiye, 150 ke andar", "What was my last order?"];
type Now = { city: string; weather: { temperature_c: number; raining: boolean } | null; suggestions: { dish_id: string; name: string; price: number; restaurant: string; eta_minutes: number; reason: string }[] };
const LABEL: Record<string, string> = { PLACED: "Placed", ACCEPTED: "Accepted", PREPARING: "Preparing", OUT_FOR_DELIVERY: "On the way", DELIVERED: "Delivered", CANCELLED: "Cancelled" };
const STEP: Record<string, string> = {
  search_restaurants: "Searched restaurants", get_menu: "Read the menu", view_cart: "Checked your cart", add_to_cart: "Added to cart", update_cart_item: "Changed your cart",
  preview_order: "Prepared the order", place_order: "Placed the order", track_order: "Checked the order", cancel_order: "Cancelled the order", get_recent_orders: "Looked at past orders", suggest_dishes: "Looked for ideas",
};
const EMPTY: Cart = { restaurant: null, items: [], total: 0, eta_minutes: null, budget: 0, over_budget: false };

export function Genie({ user, areas }: { user: ProfileView; areas: Areas }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [cart, setCart] = useState<Cart>(EMPTY);
  const [order, setOrder] = useState<Order | null>(null);
  const [past, setPast] = useState<Order[]>([]);
  const [view, setView] = useState<"chat" | "browse">("chat");
  const [checkout, setCheckout] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [showCart, setShowCart] = useState(false);
  const [ready, setReady] = useState(false);
  const [now, setNow] = useState<Now | null | undefined>(); // undefined while loading, null if it failed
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
      setPast(o.orders);
    }).finally(() => setReady(true));
  }, [attempt]);

  useEffect(() => { api<Now>("/api/suggestions").then(setNow, () => setNow(null)); }, []); // a nice extra: the page works without it
  useEffect(() => { if (entries.length) end.current?.scrollIntoView({ block: "end" }); }, [entries, busy]);

  // Live tracking: the server pushes each status change.
  const orderId = order?.order_id;
  const finished = order?.status === "DELIVERED" || order?.status === "CANCELLED";
  useEffect(() => {
    if (!orderId || finished) return;
    const source = new EventSource(`/api/orders/${orderId}/stream`);
    source.onmessage = (e) => setOrder(JSON.parse(e.data));
    return () => source.close();
  }, [orderId, finished]);

  // So the status is visible from another browser tab.
  const status = order && !finished ? LABEL[order.status] : "";
  useEffect(() => { document.title = status ? `${status} | Twiggy Genie` : "Twiggy Genie"; }, [status]);
  // The list only changes when an order starts or ends.
  useEffect(() => { if (orderId) api<{ orders: Order[] }>("/api/orders").then((o) => setPast(o.orders), () => {}); }, [orderId, finished]);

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
  const showNewCart = (c: Cart) => {
    setCart(c);
    setEntries((all) => all.map((e) => ({ ...e, preview: undefined })));
  };
  const emptyCart = () => attempt(async () => {
    for (const x of cart.items) showNewCart(await api<Cart>("/api/cart", "PATCH", { dish_id: x.dish_id, quantity: 0 }));
  });
  const placed = (o: Order) => {
    setCheckout(false);
    setOrder(o);
    showNewCart(EMPTY);
    setShowCart(true); // on a phone, go straight to tracking
  };
  const orderAgain = (id: string) => attempt(async () => {
    const { left_out, ...c } = await api<Cart & { left_out: string[] }>(`/api/orders/${id}/reorder`, "POST", { replace_cart: true });
    showNewCart(c);
    if (left_out.length) setNotice(`Left out, because it's not available or not safe for you now: ${left_out.join(", ")}.`);
  });
  const refreshCart = useCallback(async () => {
    setCart(await api<Cart>("/api/cart"));
    setEntries((all) => all.map((e) => ({ ...e, preview: undefined })));
  }, []);
  const count = cart.items.reduce((n, i) => n + i.quantity, 0);

  return (
    <div className="app">
      <header>
        <Brand />
        <button className="cart-toggle" aria-expanded={showCart} onClick={() => setShowCart(!showCart)}>{showCart ? <><Icon name="back" />Back</> : <><Icon name="cart" />Cart{!!count && <Badge label={count} />}</>}</button>
        <button aria-label="Profile and settings" onClick={() => dialog.current?.showModal()}><Icon name="user" /><span className="wide">Profile and settings</span></button>
      </header>

      <main className={showCart ? "chat hidden-mobile" : "chat"}>
        {order && !finished && (
          <button className="order-strip" onClick={() => setShowCart(true)}><span><strong>{LABEL[order.status]}</strong> {order.restaurant.name}</span><span className="track">Track order</span></button>
        )}
        <nav className="views" aria-label="Ways to order">
          <button aria-current={view === "chat" ? "page" : undefined} onClick={() => setView("chat")}>Ask Genie</button>
          <button aria-current={view === "browse" ? "page" : undefined} onClick={() => setView("browse")}>Browse menus</button>
        </nav>
        {view === "browse" && <Browse onCart={showNewCart} />}
        <div className="messages" hidden={view !== "chat"} aria-live="polite" aria-busy={busy}>
          {!ready && <p className="thinking" role="status">Loading your chat…</p>}
          {ready && !entries.length && (
            <div className="start">
              <div><h1>What are you hungry for?</h1><p className="muted">Ask in English or Hinglish. Genie checks your diet and allergies, and nothing is ordered until you say yes.</p></div>
              <div className="suggestions">{TRY.map((t) => <Button key={t} label={t} onClick={() => send(t)} />)}</div>
              {now === undefined && <div className="dishes" aria-hidden="true">{[0, 1, 2, 3].map((n) => <Skeleton key={n} index={n} height={96} radius={3} />)}</div>}
              {!!now?.suggestions.length && (
                <section className="ideas">
                  <h2>{now.weather ? `It's ${now.weather.temperature_c}°C${now.weather.raining ? " and raining" : ""} in ${now.city}. ` : ""}Ideas for right now</h2>
                  <div className="dishes">{now.suggestions.map((s) => (
                    <ClickableCard key={s.dish_id} className="dish" padding={0} label={`${s.name}, ₹${s.price}, ${s.restaurant}, about ${s.eta_minutes} minutes`} onClick={() => send(`I'd like ${s.name} from ${s.restaurant}`)}>
                      <strong>{s.name}</strong><strong>₹{s.price}</strong><small>{s.restaurant}, about {s.eta_minutes} min</small><small className="reason">{s.reason}</small>
                    </ClickableCard>
                  ))}</div>
                </section>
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
                        {STEP[t.name] ?? t.name}: <span>{t.summary ?? "working…"}</span>
                        <details><summary>Details</summary><pre>{t.name} {JSON.stringify(t.args, null, 1)}{t.ms !== undefined && `\n${t.ms} ms`}</pre></details>
                      </li>
                    ))}</ol>
                  </details>
                )}
                {e.text && <p className="text">{e.text}</p>}
                {latest && busy && !e.text && <p className="thinking"><span className="dots" aria-hidden="true"><i /><i /><i /></span>Genie is on it…</p>}
                {e.error && (
                  <Banner status="error" role="alert" title={e.error}
                    endContent={latest && !busy && entries[i - 1]?.role === "user" && <Button label="Try again" onClick={() => send(entries[i - 1].text)} />} />
                )}
                {e.preview && latest && !busy && (
                  <div className="preview">
                    <OrderSummary preview={e.preview} />
                    {e.preview.second_confirmation_reasons.map((r) => <p key={r} className="warn">{r} Genie will ask you twice.</p>)}
                    <Button variant="primary" label="Yes, order it" onClick={() => send("yes")} />
                  </div>
                )}
              </article>
            );
          })}
          <div ref={end} />
        </div>
        <form className="composer" hidden={view !== "chat"} onSubmit={(e: FormEvent) => { e.preventDefault(); void send(input); }}>
          <input aria-label="Message Genie" placeholder={voice.listening ? "Listening…" : "Tell Genie what you want"} value={input} maxLength={1000} onChange={(e) => setInput(e.target.value)} />
          {voice.supported && <button type="button" aria-pressed={voice.listening} aria-label={voice.listening ? "Stop listening" : "Speak your order"} onClick={voice.toggle}><Icon name={voice.listening ? "stop" : "mic"} /><span className="wide">{voice.listening ? "Stop" : "Speak"}</span></button>}
          <Button type="submit" variant="primary" label="Send" isDisabled={busy || !input.trim()} icon={<Icon name="send" />}><span className="wide">Send</span></Button>
        </form>
      </main>

      <aside className={showCart ? "" : "hidden-mobile"}>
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
              <Button variant="primary" label="Review order" isDisabled={busy} onClick={() => setCheckout(true)} />
              <ShareCart onChange={refreshCart} />
              <ConfirmButton label="Empty cart" yes="Yes, empty it" no="Keep it" onYes={emptyCart} />
            </>
          ) : ready ? <EmptyState isCompact headingLevel={3} icon={<Icon name="cart" />} title="Your cart is empty" description="Tell Genie what you feel like." /> : <Skeleton height={120} radius={3} />}
        </section>
        {order && !finished && (
          <section>
            <h2>Your order</h2>
            <p className="muted">{order.restaurant.name}, ₹{order.total}</p>
            <Stepper orientation="vertical" label="Order progress" activeStep={order.timeline.findIndex((t) => t.status === order.status)}>
              {order.timeline.map((t, i) => <Step key={t.status} step={i} label={LABEL[t.status]} />)}
            </Stepper>
            {order.can_cancel && <ConfirmButton label="Cancel order" yes="Yes, cancel it" no="Keep it" onYes={() => attempt(async () => setOrder(await api<Order>(`/api/orders/${order.order_id}/cancel`, "POST")))} />}
          </section>
        )}
        {past.some((o) => o.order_id !== orderId || finished) && <PastOrders orders={past.filter((o) => o.order_id !== orderId || finished)} cartFull={!!cart.items.length} onReorder={orderAgain} />}
      </aside>

      {notice && <div className="toast" role="alert"><p>{notice}</p><button aria-label="Dismiss" onClick={() => setNotice("")}><Icon name="close" /></button></div>}
      {checkout && <Checkout onClose={() => setCheckout(false)} onPlaced={placed} />}
      <Settings dialog={dialog} user={user} areas={areas} voice={voice} />
    </div>
  );
}

/** Asks once more before something that can't be undone. */
function ConfirmButton({ label, yes, no, onYes }: { label: string; yes: string; no: string; onYes: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <Button label={label} onClick={() => setAsking(true)} />;
  return (
    <span className="confirm" role="group" aria-label={label}>
      <button autoFocus onClick={() => setAsking(false)}>{no}</button>
      <Button variant="destructive" label={yes} onClick={() => { setAsking(false); onYes(); }} />
    </span>
  );
}

function Settings({ dialog, user, areas, voice }: { dialog: React.RefObject<HTMLDialogElement | null>; user: ProfileView; areas: Areas; voice: ReturnType<typeof useVoice> }) {
  const [error, setError] = useState("");
  const [token, setToken] = useState("");
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState("");
  const copy = (name: string, text: string) => navigator.clipboard.writeText(text).then(() => setCopied(name), () => setError("Couldn't copy. Select the text and copy it."));
  useEffect(() => setOrigin(location.origin), []); // unknown while rendering on the server
  const act = async (fn: () => Promise<unknown>, reload = true) => {
    setError("");
    try { await fn(); if (reload) location.reload(); } catch (e) { setError((e as Error).message); }
  };
  return (
    <dialog ref={dialog} aria-label="Profile and settings">
      <div className="dialog-head"><h2>Profile and settings</h2><button className="round" aria-label="Close" onClick={() => dialog.current?.close()}><Icon name="close" /></button></div>
      {error && <Banner status="error" role="alert" title={error} />}
      <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void act(() => api("/api/profile", "PUT", readProfile(f))); }}>
        <ProfileFields areas={areas} value={user} />
        <Button type="submit" variant="primary" label="Save profile" />
      </form>
      <section>
        <h3>Use Twiggy from another assistant</h3>
        <p>Add this server to Claude, Cursor or MCP Inspector (Streamable HTTP) with your personal token.</p>
        <div className="copy-row"><code className="token">{origin}/mcp</code><Button label={copied === "url" ? "Copied" : "Copy"} onClick={() => copy("url", `${origin}/mcp`)} /></div>
        {token ? <><p>Your token, shown once. Anyone who has it can order as you.</p><div className="copy-row"><code className="token">{token}</code><Button label={copied === "token" ? "Copied" : "Copy"} onClick={() => copy("token", token)} /></div></>
          : <Button label="Create a token" onClick={() => act(async () => setToken((await api<{ token: string }>("/api/mcp-token", "POST")).token), false)} />}
      </section>
      <section className="actions">
        {voice.supported && <button aria-pressed={voice.aloud} onClick={voice.toggleAloud}>{voice.aloud ? "Stop reading replies aloud" : "Read replies aloud"}</button>}
        <ConfirmButton label="Clear chat" yes="Yes, clear it" no="Keep it" onYes={() => act(() => api("/api/chat", "DELETE"))} />
        <Button label="Log out" onClick={() => act(() => api("/api/auth/logout", "POST"))} />
      </section>
    </dialog>
  );
}
