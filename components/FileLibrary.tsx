"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Icon } from "@/components/icons";
import { api } from "@/lib/api-client";

export type LibraryAsset = {
  id: string;
  kind: string;
  name: string;
  batchId: string | null;
  state: "UPLOADING" | "WAITING" | "QUEUED" | "PROCESSING" | "READY" | "FAILED";
  error: string | null;
};

const LABEL: Record<LibraryAsset["state"], string> = {
  UPLOADING: "Uploading",
  WAITING: "Waiting",
  QUEUED: "Queued",
  PROCESSING: "Reading…",
  READY: "Ready",
  FAILED: "Failed",
};
const ACTIVE = new Set(["QUEUED", "PROCESSING"]);

type StatusRes = { job: { status: LibraryAsset["state"]; errorMessage: string | null } | null };

export function FileLibrary({ initial }: { initial: LibraryAsset[] }) {
  const router = useRouter();
  const [live, setLive] = useState<Record<string, Pick<LibraryAsset, "state" | "error">>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const assets = initial.map((a) => ({ ...a, ...live[a.id] }));
  const pending = assets.filter((a) => ACTIVE.has(a.state)).map((a) => a.id);
  const pendingKey = pending.join(",");

  // Poll only files still being extracted.
  useEffect(() => {
    if (!pendingKey) return;
    const timer = setInterval(async () => {
      const results = await Promise.all(
        pendingKey.split(",").map((id) => api<StatusRes>(`/api/uploads/${id}`).then((r) => [id, r] as const).catch(() => null)),
      );
      setLive((prev) => {
        const next = { ...prev };
        for (const r of results) if (r?.[1].job) next[r[0]] = { state: r[1].job.status, error: r[1].job.errorMessage };
        return next;
      });
    }, 3000);
    return () => clearInterval(timer);
  }, [pendingKey]);

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  async function retry(id: string) {
    setError(null);
    try {
      await api(`/api/uploads/${id}/retry`, { method: "POST" });
      setLive((p) => ({ ...p, [id]: { state: "QUEUED", error: null } }));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function remove(a: LibraryAsset) {
    if (!window.confirm(`Delete "${a.name}"? Its extracted text and any study items made from it will be removed.`)) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/uploads/${a.id}`, { method: "DELETE" });
      setSelected((s) => {
        const n = new Set(s);
        n.delete(a.id);
        return n;
      });
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const { id } = await api<{ id: string }>("/api/reviewers", {
        body: { title: form.get("title"), subject: form.get("subject"), assetIds: [...selected] },
      });
      router.push(`/reviewers/${id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  if (assets.length === 0) return null;
  return (
    <section aria-labelledby="files-h" className="card stack">
      <h2 id="files-h">Your files</h2>
      <p className="muted">Select ready files to combine them into one reviewer.</p>
      <ul className="list">
        {assets.map((a) => (
          <li key={a.id} className="row spread inset" style={{ padding: "10px 14px" }}>
            <label className="row" style={{ gap: 10, cursor: a.state === "READY" ? "pointer" : "default", minHeight: 44 }}>
              <input
                type="checkbox"
                checked={selected.has(a.id)}
                onChange={() => toggle(a.id)}
                disabled={a.state !== "READY"}
                style={{ width: 20, height: 20, accentColor: "var(--neu-accent)" }}
              />
              <span>
                {a.name} <span className="muted">· {a.kind === "IMAGE" ? "Photo" : a.kind}</span>
              </span>
            </label>
            <span className="stack" style={{ gap: 2, alignItems: "flex-end" }}>
              <span className={`badge ${a.state === "FAILED" ? "badge-warn" : ""}`}>
                {a.state === "FAILED" && <Icon name="alert" size={14} />} {LABEL[a.state]}
              </span>
              {a.error && <span className={a.state === "FAILED" ? "error hint" : "hint"}>{a.error}</span>}
              <span className="row" style={{ gap: 6 }}>
                {a.state === "FAILED" && (
                  <button type="button" className="btn" disabled={busy} onClick={() => retry(a.id)}>
                    <Icon name="refresh" size={16} /> Retry
                  </button>
                )}
                <button type="button" className="btn icon-btn btn-danger" disabled={busy} onClick={() => remove(a)} aria-label={`Delete ${a.name}`}>
                  <Icon name="x" size={16} />
                </button>
              </span>
            </span>
          </li>
        ))}
      </ul>

      {selected.size > 0 && (
        <form className="stack panel" onSubmit={create}>
          <h3>New reviewer from {selected.size} file(s)</h3>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <div className="field" style={{ flex: "2 1 240px" }}>
              <label htmlFor="rev-title">Title</label>
              <input id="rev-title" name="title" className="input" required maxLength={200} placeholder="e.g. Biology Midterm" />
            </div>
            <div className="field" style={{ flex: "1 1 160px" }}>
              <label htmlFor="rev-subject">Subject (optional)</label>
              <input id="rev-subject" name="subject" className="input" maxLength={100} />
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <Icon name="plus" /> {busy ? "Building…" : "Create reviewer"}
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  );
}
