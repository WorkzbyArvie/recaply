"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Icon } from "@/components/icons";
import { api } from "@/lib/api-client";
import { jumpToSource, sourceLabel } from "./jumpToSource";

type Question = { id: string; type: "MULTIPLE_CHOICE" | "TRUE_FALSE" | "SHORT_RECALL"; prompt: string; choices: string[] | null };
type Result = {
  studyItemId: string;
  isCorrect: boolean;
  correctAnswer: string | boolean | null;
  explanation: string | null;
  source: { assetId: string; sourceKind: string; sourceIndex: number } | null;
};
type Graded = { correct: number; total: number; results: Result[] };

export function Quiz({ reviewerId }: { reviewerId: string }) {
  const [questions, setQuestions] = useState<Question[] | null>(null);
  const [graded, setGraded] = useState<Graded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    setGraded(null);
    try {
      setQuestions((await api<{ questions: Question[] }>(`/api/reviewers/${reviewerId}/quiz?limit=10`)).questions);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [reviewerId]);
  useEffect(() => void load(), [load]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!questions) return;
    const f = new FormData(e.currentTarget);
    const answers = questions.map((q) => {
      const v = f.get(q.id);
      const response =
        q.type === "MULTIPLE_CHOICE" ? { index: v === null ? -1 : Number(v) } : q.type === "TRUE_FALSE" ? { value: v === "true" } : { text: String(v ?? "") };
      return { studyItemId: q.id, response };
    });
    setBusy(true);
    setError(null);
    try {
      setGraded(await api<Graded>(`/api/reviewers/${reviewerId}/quiz`, { body: { answers } }));
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function newQuiz() {
    setBusy(true);
    try {
      await api(`/api/reviewers/${reviewerId}/quiz/regenerate`, { method: "POST" });
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!questions) return error ? <p role="alert" className="error">{error}</p> : <p className="muted" aria-busy="true">Loading quiz…</p>;
  if (questions.length === 0) return <div className="panel muted">No quiz questions yet. Sections need terms with definitions.</div>;
  const resultFor = (id: string) => graded?.results.find((r) => r.studyItemId === id);

  return (
    <form className="stack" style={{ gap: 20 }} onSubmit={submit}>
      {graded && (
        <div className="card row spread" role="status">
          <strong>
            You scored {graded.correct} / {graded.total}
          </strong>
          <button type="button" className="btn btn-primary" onClick={newQuiz} disabled={busy}>
            <Icon name="refresh" /> New quiz
          </button>
        </div>
      )}

      {questions.map((q, n) => {
        const r = resultFor(q.id);
        return (
          <fieldset key={q.id} className="panel reading stack" style={{ maxWidth: "none" }} disabled={!!graded}>
            <legend className="sr-only">Question {n + 1}</legend>
            <p style={{ fontWeight: 600 }}>
              {n + 1}. {q.prompt}
            </p>
            {q.type === "MULTIPLE_CHOICE" &&
              q.choices?.map((c, i) => (
                <label key={i} className="row inset" style={{ padding: "10px 14px", minHeight: 44, cursor: "pointer" }}>
                  <input type="radio" name={q.id} value={i} required style={{ width: 20, height: 20, accentColor: "var(--neu-accent)" }} /> {c}
                </label>
              ))}
            {q.type === "TRUE_FALSE" && (
              <div className="row">
                {["true", "false"].map((v) => (
                  <label key={v} className="row inset" style={{ padding: "10px 18px", minHeight: 44, cursor: "pointer" }}>
                    <input type="radio" name={q.id} value={v} required style={{ width: 20, height: 20, accentColor: "var(--neu-accent)" }} /> {v === "true" ? "True" : "False"}
                  </label>
                ))}
              </div>
            )}
            {q.type === "SHORT_RECALL" && (
              <div className="field">
                <label htmlFor={`a-${q.id}`} className="sr-only">Your answer</label>
                <input id={`a-${q.id}`} name={q.id} className="input" required maxLength={500} autoComplete="off" placeholder="Type the term" />
              </div>
            )}
            {r && (
              <div className={r.isCorrect ? "success" : "error"} role="note">
                <strong className="row" style={{ gap: 6 }}>
                  <Icon name={r.isCorrect ? "check" : "x"} size={18} /> {r.isCorrect ? "Correct" : `Answer: ${String(r.correctAnswer)}`}
                </strong>
                {r.explanation && <p style={{ color: "var(--neu-ink)", marginTop: 6 }}>{r.explanation}</p>}
                {r.source && (
                  <button type="button" className="btn btn-ghost" onClick={() => jumpToSource(r.source!).catch((e: Error) => setError(e.message))}>
                    <Icon name="external" size={16} /> {sourceLabel(r.source)}
                  </button>
                )}
              </div>
            )}
          </fieldset>
        );
      })}

      {error && <p role="alert" className="error">{error}</p>}
      {!graded && (
        <div className="row">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            <Icon name="check" /> {busy ? "Grading…" : "Submit answers"}
          </button>
        </div>
      )}
    </form>
  );
}
