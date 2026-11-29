"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Icon } from "@/components/icons";
import { api } from "@/lib/api-client";
import type { ReviewerDetail } from "@/lib/reviewer/service";
import { highlight } from "./QuickScan";
import { jumpToSource, sourceLabel } from "./jumpToSource";

type Section = ReviewerDetail["sections"][number];
type Citation = Section["citations"][number];

export function GuidedNotes({ reviewerId, sections }: { reviewerId: string; sections: Section[] }) {
  return (
    <div className="stack" style={{ gap: 20 }}>
      {sections.map((s) => (
        <SectionCard key={s.id} reviewerId={reviewerId} section={s} />
      ))}
    </div>
  );
}

function SectionCard({ reviewerId, section: s }: { reviewerId: string; section: Section }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [fixing, setFixing] = useState<Citation | null>(null);
  const [msg, setMsg] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const base = `/api/reviewers/${reviewerId}/sections/${s.id}`;

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setMsg(null);
    try {
      await action();
      setMsg({ error: false, text: done });
      router.refresh();
      return true;
    } catch (err) {
      setMsg({ error: true, text: (err as Error).message });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const lines = (k: string) => String(f.get(k) ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
    const ok = await run(
      () =>
        api(base, {
          method: "PATCH",
          body: { title: f.get("title"), body: { ...s.body, bullets: lines("bullets"), examples: lines("examples"), explanation: String(f.get("explanation") ?? "") } },
        }),
      "Your edits are saved and will be kept when this section is regenerated.",
    );
    if (ok) setEditing(false);
  }

  async function saveFix(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!fixing) return;
    const text = String(new FormData(e.currentTarget).get("corrected") ?? "");
    const ok = await run(async () => {
      await api(`/api/source-blocks/${fixing.id}`, { method: "PATCH", body: { correctedText: text } });
      await api(`${base}/regenerate`, { method: "POST" });
    }, "Text corrected and section regenerated.");
    if (ok) setFixing(null);
  }

  return (
    <article className="panel reading stack" aria-labelledby={`gn-${s.id}`} style={{ maxWidth: "none" }}>
      <div className="row spread">
        <h2 id={`gn-${s.id}`} style={{ margin: 0 }}>
          {s.title} {s.isOverridden && <span className="badge">Edited</span>}
        </h2>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn" onClick={() => setEditing((v) => !v)} aria-expanded={editing} disabled={busy}>
            <Icon name="edit" size={18} /> {editing ? "Close" : "Edit"}
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => run(() => api(`${base}/regenerate`, { method: "POST" }), s.isOverridden ? "Regenerated. Your edits were kept." : "Section regenerated.")}
          >
            <Icon name="refresh" size={18} /> Regenerate
          </button>
          {s.isOverridden && (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run(() => api(base, { method: "PATCH", body: { reset: true } }), "Showing generated notes again.")}>
              Reset edits
            </button>
          )}
        </div>
      </div>

      {editing ? (
        <form className="stack" onSubmit={saveEdit}>
          <div className="field">
            <label htmlFor={`t-${s.id}`}>Title</label>
            <input id={`t-${s.id}`} name="title" className="input" defaultValue={s.title} required maxLength={200} />
          </div>
          <div className="field">
            <label htmlFor={`b-${s.id}`}>Key points (one per line)</label>
            <textarea id={`b-${s.id}`} name="bullets" className="textarea" defaultValue={s.body.bullets.join("\n")} />
          </div>
          <div className="field">
            <label htmlFor={`e-${s.id}`}>Explanation</label>
            <textarea id={`e-${s.id}`} name="explanation" className="textarea" defaultValue={s.body.explanation} />
          </div>
          <div className="field">
            <label htmlFor={`x-${s.id}`}>Examples (one per line)</label>
            <textarea id={`x-${s.id}`} name="examples" className="textarea" defaultValue={s.body.examples.join("\n")} />
          </div>
          <div className="row">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <Icon name="check" size={18} /> Save edits
            </button>
          </div>
        </form>
      ) : (
        <>
          {s.body.explanation && <p>{highlight(s.body.explanation, s.body.keyTerms)}</p>}
          {s.body.definitions.length > 0 && (
            <dl className="stack" style={{ gap: 8 }}>
              {s.body.definitions.map((d, i) => (
                <div key={i}>
                  <dt className="key-term">{d.term}</dt>
                  <dd style={{ margin: 0 }}>{d.definition}</dd>
                </div>
              ))}
            </dl>
          )}
          {s.body.formulas.length > 0 && (
            <div className="row">
              {s.body.formulas.map((f, i) => (
                <span key={i}>
                  <code className="formula">{f.right ? `${f.left} = ${f.right}` : f.left}</code>
                  {f.meaning && <span className="formula-meaning">{f.meaning}</span>}
                </span>
              ))}
            </div>
          )}
          {s.body.examples.length > 0 && (
            <div>
              <h3>Examples</h3>
              <ul>
                {s.body.examples.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      <div className="row" aria-label="Sources">
        {s.citations.map((c) => (
          <span key={c.id} className="row" style={{ gap: 6 }}>
            <button type="button" className="btn btn-ghost" onClick={() => jumpToSource(c).catch((err: Error) => setMsg({ error: true, text: err.message }))}>
              <Icon name="external" size={16} /> {sourceLabel(c)}
            </button>
            {c.lowConfidence && (
              <button type="button" className="badge badge-warn" style={{ minHeight: 44, border: 0, cursor: "pointer", font: "inherit" }} onClick={() => setFixing(c)}>
                <Icon name="alert" size={14} /> Check text
              </button>
            )}
          </span>
        ))}
      </div>

      {fixing && (
        <form className="stack inset" style={{ padding: 16 }} onSubmit={saveFix}>
          <div className="field">
            <label htmlFor={`fix-${fixing.id}`}>Fix misread text from {sourceLabel(fixing)}</label>
            <textarea id={`fix-${fixing.id}`} name="corrected" className="textarea" defaultValue={fixing.text} required maxLength={20000} />
            <span className="hint">The text recognizer wasn&apos;t sure about this part. Correct any wrong words, then save.</span>
          </div>
          <div className="row">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Save & regenerate
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setFixing(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {msg && (
        <p role={msg.error ? "alert" : "status"} className={msg.error ? "error" : "success"}>
          {msg.text}
        </p>
      )}
    </article>
  );
}
