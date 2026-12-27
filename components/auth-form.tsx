"use client";
import { useState, type FormEvent } from "react";
import { api } from "./api";
import { ProfileFields, readProfile, type Areas } from "./profile-fields";

export function AuthForm({ areas }: { areas: Areas }) {
  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const creds = { email: form.get("email"), password: form.get("password") };
      await api(`/api/auth/${mode}`, "POST", mode === "signup" ? { ...creds, profile: readProfile(form) } : creds);
      location.reload();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="welcome">
      <section className="pitch">
        <p className="brand">Twiggy Genie</p>
        <h1>Say what you feel like eating.</h1>
        <p>Genie finds it nearby, skips anything you can&apos;t eat, and always asks before it orders.</p>
        <blockquote>“Something spicy under ₹300 in 30 minutes, no peanuts”</blockquote>
      </section>
      <form className="card" onSubmit={submit}>
        <h2>{mode === "signup" ? "Create your account" : "Welcome back"}</h2>
        <label className="field">Email<input name="email" type="email" required autoComplete="email" /></label>
        <label className="field">Password{mode === "signup" && <small>At least 8 characters</small>}
          <input name="password" type="password" required minLength={8} autoComplete={mode === "signup" ? "new-password" : "current-password"} />
        </label>
        {mode === "signup" && <ProfileFields areas={areas} />}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? "One moment…" : mode === "signup" ? "Create account" : "Log in"}</button>
        <button type="button" className="link" onClick={() => { setMode(mode === "signup" ? "login" : "signup"); setError(""); }}>
          {mode === "signup" ? "I already have an account" : "Create a new account"}
        </button>
      </form>
    </main>
  );
}
