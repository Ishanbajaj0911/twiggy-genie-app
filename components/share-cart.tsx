"use client";
import { Button } from "@astryxdesign/core/Button";
import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { Icon } from "./icons";

type Host = { active: boolean; added: { guest: string; name: string; quantity: number }[] };

/** Lets the host share the cart. While a link is live, it checks for friends' additions. */
export function ShareCart({ onChange }: { onChange: () => Promise<void> }) {
  const [host, setHost] = useState<Host>({ active: false, added: [] });
  const [link, setLink] = useState("");
  const [note, setNote] = useState("");
  const seen = useRef(0);

  useEffect(() => { api<Host>("/api/group").then((h) => { seen.current = h.added.length; setHost(h); }, () => {}); }, []);
  useEffect(() => {
    if (!host.active) return;
    const timer = setInterval(async () => {
      try {
        const h = await api<Host>("/api/group");
        if (h.added.length !== seen.current) { seen.current = h.added.length; await onChange(); }
        setHost(h);
      } catch { /* try again on the next tick */ }
    }, 4000);
    return () => clearInterval(timer);
  }, [host.active, onChange]);

  async function open() {
    try {
      const { token } = await api<{ token: string }>("/api/group", "POST");
      seen.current = 0;
      setLink(`${location.origin}/group/${token}`);
      setHost({ active: true, added: [] });
      setNote("");
    } catch (e) { setNote((e as Error).message); }
  }
  async function close() {
    try { await api("/api/group", "DELETE"); setHost({ active: false, added: [] }); setLink(""); setNote(""); } catch (e) { setNote((e as Error).message); }
  }
  const copy = () => navigator.clipboard.writeText(link).then(() => setNote("Link copied."), () => setNote("Couldn't copy. Select the link and copy it."));

  return (
    <div className="share">
      {!host.active && <Button label="Order with friends" icon={<Icon name="friends" />} onClick={open} />}
      {host.active && (
        <>
          <strong>Group order is open</strong>
          {link ? <><input readOnly aria-label="Group order link" value={link} onFocus={(e) => e.target.select()} /><Button label="Copy link" onClick={copy} /></>
            : <Button label="Get a new link" onClick={open} />}
          {host.added.length ? <ul>{host.added.map((a, i) => <li key={i}>{a.guest} added {a.quantity} × {a.name}</li>)}</ul> : <p className="muted">Friends can add dishes from this restaurant for the next 3 hours.</p>}
          <Button label="Stop sharing" onClick={close} />
        </>
      )}
      {note && <p className="muted" aria-live="polite">{note}</p>}
    </div>
  );
}
