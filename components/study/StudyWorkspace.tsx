"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type KeyboardEvent } from "react";
import { Icon, type IconName } from "@/components/icons";
import { api } from "@/lib/api-client";
import type { ReviewerDetail } from "@/lib/reviewer/service";
import { QuickScan } from "./QuickScan";
import { GuidedNotes } from "./GuidedNotes";
import { Flashcards } from "./Flashcards";
import { Quiz } from "./Quiz";

const MODES: { id: string; label: string; icon: IconName }[] = [
  { id: "quick", label: "Quick Scan", icon: "check" },
  { id: "guided", label: "Guided Notes", icon: "edit" },
  { id: "flash", label: "Flashcards", icon: "refresh" },
  { id: "quiz", label: "Practice Quiz", icon: "alert" },
  { id: "calm", label: "Low-Strain", icon: "leaf" },
];

export function StudyWorkspace({ reviewer }: { reviewer: ReviewerDetail }) {
  const [mode, setMode] = useState("quick");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const router = useRouter();

  async function deleteReviewer() {
    if (!window.confirm(`Delete "${reviewer.title}"? Your files are kept; notes, edits and study progress for this reviewer are removed.`)) return;
    try {
      await api(`/api/reviewers/${reviewer.id}`, { method: "DELETE" });
      router.replace("/dashboard");
      router.refresh();
    } catch (err) {
      setDeleteError((err as Error).message);
    }
  }

  // Arrow-key navigation between tabs (WAI-ARIA tabs pattern).
  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const i = MODES.findIndex((m) => m.id === mode);
    const next = MODES[(i + (e.key === "ArrowRight" ? 1 : MODES.length - 1)) % MODES.length]!;
    setMode(next.id);
    document.getElementById(`tab-${next.id}`)?.focus();
  }

  return (
    <div className="stack" style={{ gap: 24 }}>
      <header className="row spread" style={{ alignItems: "flex-start" }}>
        <div className="stack" style={{ gap: 4 }}>
          <h1>{reviewer.title}</h1>
          <p className="muted">
            {reviewer.subject ? `${reviewer.subject} · ` : ""}
            {reviewer.sections.length} sections from {reviewer.files.map((f) => f.originalName).join(", ")}
          </p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <span className="hint row" style={{ gap: 4 }} title="Reviewers, edits and study progress are saved to your account automatically.">
            <Icon name="check" size={16} /> Saved to your library
          </span>
          {reviewer.status === "READY" && reviewer.sections.length > 0 && (
            <a href={`/reviewers/${reviewer.id}/print?auto=1`} target="_blank" rel="noopener" className="btn btn-primary">
              <Icon name="upload" size={18} style={{ rotate: "180deg" }} /> Export PDF
            </a>
          )}
          <button type="button" className="btn btn-danger" onClick={deleteReviewer}>
            <Icon name="x" size={18} /> Delete
          </button>
        </div>
      </header>
      {deleteError && <p role="alert" className="error">{deleteError}</p>}
      <BuildStatus reviewer={reviewer} />

      {reviewer.sections.length > 0 && (
      <>
      <div role="tablist" aria-label="Review mode" className="tabs" onKeyDown={onKey}>
        {MODES.map((m) => (
          <button
            key={m.id}
            id={`tab-${m.id}`}
            role="tab"
            type="button"
            className="tab"
            aria-selected={mode === m.id}
            aria-controls={`panel-${m.id}`}
            tabIndex={mode === m.id ? 0 : -1}
            onClick={() => setMode(m.id)}
          >
            <Icon name={m.icon} size={18} /> {m.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${mode}`} aria-labelledby={`tab-${mode}`}>
        {mode === "quick" && <QuickScan sections={reviewer.sections} />}
        {mode === "guided" && <GuidedNotes reviewerId={reviewer.id} sections={reviewer.sections} />}
        {mode === "flash" && <Flashcards reviewerId={reviewer.id} />}
        {mode === "quiz" && <Quiz reviewerId={reviewer.id} />}
        {mode === "calm" && (
          // Calm scoped to this panel even if the user's global preset is Standard.
          <div data-comfort="CALM">
            <QuickScan sections={reviewer.sections} calm />
          </div>
        )}
      </div>
      </>
      )}
    </div>
  );
}

/** Background build state: live progress while GENERATING, retry when FAILED, a note when rules were used. */
function BuildStatus({ reviewer }: { reviewer: ReviewerDetail }) {
  const router = useRouter();
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generating = reviewer.status === "GENERATING";

  useEffect(() => {
    if (!generating) return;
    // Poll the status API (never cached) and do a full reload once the build finishes; router.refresh()
    // alone could keep serving the cached "building" payload on the hosted deployment.
    const t = setInterval(async () => {
      try {
        const r = await api<{ status: string }>(`/api/reviewers/${reviewer.id}`);
        if (r.status !== "GENERATING") window.location.reload();
      } catch {
        /* transient; try again on the next tick */
      }
    }, 4000);
    return () => clearInterval(t);
  }, [generating, reviewer.id]);

  if (generating) {
    return (
      <div className="card build-status stack" role="status" aria-live="polite">
        <div className="row" style={{ gap: 14 }}>
          <span className="spinner" aria-hidden="true" />
          <div>
            <strong>Building your reviewer…</strong>
            <p className="muted" style={{ margin: 0 }}>
              Reading {reviewer.files.length} file(s), organising topics, and writing notes, flashcards and quiz questions. This usually takes 1–3 minutes; you can leave this page.
            </p>
          </div>
        </div>
        <div className="track indeterminate" aria-hidden="true"><span /></div>
      </div>
    );
  }
  if (reviewer.status === "FAILED") {
    return (
      <div className="panel stack" role="alert">
        <strong className="error row" style={{ gap: 8 }}><Icon name="alert" size={18} /> This reviewer couldn&apos;t be built.</strong>
        {reviewer.generationError && <p className="muted" style={{ margin: 0 }}>{reviewer.generationError}</p>}
        <div className="row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={retrying}
            onClick={async () => {
              setRetrying(true);
              try {
                await api(`/api/reviewers/${reviewer.id}/retry`, { method: "POST" });
                router.refresh();
              } catch (err) {
                setError((err as Error).message);
                setRetrying(false);
              }
            }}
          >
            <Icon name="refresh" size={18} /> Try again
          </button>
        </div>
        {error && <p className="error">{error}</p>}
      </div>
    );
  }
  if (reviewer.generationError) {
    return (
      <p className="hint row" style={{ gap: 8 }} role="note">
        <Icon name="alert" size={16} /> {reviewer.generationError}
      </p>
    );
  }
  return null;
}
