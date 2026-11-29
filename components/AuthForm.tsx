"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Icon } from "@/components/icons";
import { api } from "@/lib/api-client";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isLogin = mode === "login";

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await api(`/api/auth/${mode}`, { body: { email: form.get("email"), password: form.get("password") } });
      router.replace("/dashboard");
      router.refresh(); // re-render layout with this user's saved theme
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="auth-wrap landing-scene">
      <div className="blobs" aria-hidden="true">
        <span className="blob b1" /><span className="blob b3" /><span className="ring r1" />
      </div>
      <div className="glass auth-card stack enter" style={{ padding: 32, position: "relative", zIndex: 2 }}>
        <div className="row spread">
          <Link href="/" className="btn btn-ghost back-link" aria-label="Back to home">
            <Icon name="up" size={18} style={{ rotate: "-90deg" }} /> Back
          </Link>
          <Link href="/" className="brand" style={{ padding: 0 }}>
            <span className="brand-mark"><Icon name="logo" size={22} /></span> Recaply
          </Link>
        </div>
        <h1>{isLogin ? "Welcome back" : "Create your account"}</h1>
        <p className="muted">{isLogin ? "Log in to continue reviewing." : "Your notes and reviewers stay private to you."}</p>
        <form className="stack" onSubmit={submit}>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" name="email" type="email" className="input" autoComplete="email" required maxLength={254} />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              name="password"
              type="password"
              className="input"
              autoComplete={isLogin ? "current-password" : "new-password"}
              required
              minLength={8}
              maxLength={128}
              aria-describedby="password-hint"
            />
            {!isLogin && <span id="password-hint" className="hint">At least 8 characters.</span>}
          </div>
          {error && (
            <p role="alert" className="error row">
              <Icon name="alert" size={18} /> {error}
            </p>
          )}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Please wait…" : isLogin ? "Log in" : "Create account"}
          </button>
        </form>
        <p className="muted">
          {isLogin ? "New here? " : "Already have an account? "}
          <Link href={isLogin ? "/register" : "/login"}>{isLogin ? "Create an account" : "Log in"}</Link>
        </p>
      </div>
    </main>
  );
}
