import Link from "next/link";

export default function NotFound() {
  return (
    <main className="auth-wrap">
      <div className="card auth-card stack">
        <h1>Not found</h1>
        <p className="muted">This page doesn&apos;t exist, or it belongs to another account.</p>
        <Link href="/dashboard" className="btn btn-primary">
          Back to dashboard
        </Link>
      </div>
    </main>
  );
}
