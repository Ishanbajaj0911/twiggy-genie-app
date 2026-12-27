"use client";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { useState, type FormEvent } from "react";
import { api } from "./api";
import { Brand } from "./icons";
import { ProfileFields, readProfile, type Areas } from "./profile-fields";

export function AuthForm({ areas }: { areas: Areas }) {
  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);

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
        <Brand />
        <h1>Say what you feel like eating.</h1>
        <p>Genie finds it nearby, skips anything you can&apos;t eat, and always asks before it orders.</p>
        <blockquote>“Something spicy under ₹300 in 30 minutes, no peanuts”</blockquote>
      </section>
      <form className="card" onSubmit={submit}>
        <h2>{mode === "signup" ? "Create your account" : "Welcome back"}</h2>
        <label className="field">Email<input name="email" type="email" required autoComplete="email" /></label>
        <div className="field">
          <label htmlFor="password">Password</label>
          {mode === "signup" && <small id="password-hint">At least 8 characters</small>}
          <span className="password">
            <input id="password" name="password" type={visible ? "text" : "password"} required minLength={8} aria-describedby={mode === "signup" ? "password-hint" : undefined} autoComplete={mode === "signup" ? "new-password" : "current-password"} />
            <button type="button" className="link" aria-label={visible ? "Hide password" : "Show password"} onClick={() => setVisible(!visible)}>{visible ? "Hide" : "Show"}</button>
          </span>
        </div>
        {mode === "signup" && <ProfileFields areas={areas} />}
        {error && <Banner status="error" role="alert" title={error} />}
        <Button type="submit" variant="primary" isLoading={busy} label={mode === "signup" ? "Create account" : "Log in"} />
        <button type="button" className="link" onClick={() => { setMode(mode === "signup" ? "login" : "signup"); setError(""); }}>
          {mode === "signup" ? "I already have an account" : "Create a new account"}
        </button>
      </form>
    </main>
  );
}
