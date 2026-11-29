"use client";

// Error boundary for every route. Details are logged server-side (instrumentation.ts); users see a safe message.
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="auth-wrap">
      <div className="card auth-card stack" role="alert">
        <h1>Something went wrong</h1>
        <p className="muted">
          Your data is safe. Try again, and if this keeps happening, share this reference: <code>{error.digest ?? "n/a"}</code>
        </p>
        <div className="row">
          <button type="button" className="btn btn-primary" onClick={reset}>
            Try again
          </button>
          <a href="/dashboard" className="btn">
            Dashboard
          </a>
        </div>
      </div>
    </main>
  );
}
