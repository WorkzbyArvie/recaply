"use client";

import { useState, type KeyboardEvent } from "react";
import { Icon } from "@/components/icons";

const CARDS = [
  { front: "Mitochondria", back: "Powerhouse of the cell: makes ATP through cellular respiration.", source: "Slide 14" },
  { front: "Osmosis", back: "Diffusion of water across a semi-permeable membrane.", source: "Page 3" },
  { front: "F = m × a", back: "Newton's second law: force equals mass times acceleration.", source: "Photo 2" },
];
const NOTES = [
  { term: "Mitochondria", text: "produce ATP via cellular respiration" },
  { term: "Ribosome", text: "site of protein synthesis" },
  { term: "Osmosis", text: "water moves toward higher solute concentration" },
];
const QUIZ = {
  prompt: "Which best describes Osmosis?",
  choices: ["Site of protein synthesis", "Diffusion of water across a membrane", "Powerhouse of the cell"],
  answer: 1,
};
const TABS = ["Quick Scan", "Flashcards", "Quiz"] as const;
type Tab = (typeof TABS)[number];
const SCORE = { MISSED: 0, SHAKY: 0.5, GOT_IT: 1 } as const;
type Rating = keyof typeof SCORE;

/** Live mini version of the Study Workspace: three working modes, flip + rate, quiz feedback. */
export function HeroDemo() {
  const [tab, setTab] = useState<Tab>("Flashcards");
  const [i, setI] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [mastery, setMastery] = useState(42);
  const [gain, setGain] = useState<{ id: number; value: number } | null>(null);
  const [leaving, setLeaving] = useState<Rating | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const card = CARDS[i % CARDS.length]!;

  function bump(score: number) {
    setMastery((m) => {
      const next = Math.min(100, Math.round(m + 0.3 * (score * 100 - m)));
      setGain({ id: Date.now(), value: next - m });
      return next;
    });
  }

  function rate(r: Rating) {
    if (leaving) return;
    bump(SCORE[r]);
    setLeaving(r);
    setTimeout(() => {
      setFlipped(false);
      setI((n) => n + 1);
      setLeaving(null);
    }, 320);
  }

  function answer(idx: number) {
    if (picked !== null) return;
    setPicked(idx);
    bump(idx === QUIZ.answer ? 1 : 0);
  }

  // Arrow keys move between tabs (WAI-ARIA tabs pattern).
  function onTabKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const next = TABS[(TABS.indexOf(tab) + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length]!;
    setTab(next);
    document.getElementById(`demo-tab-${next}`)?.focus();
  }

  return (
    <div className="hero-preview">
      <div className="glass demo stack" style={{ gap: 14 }}>
        <div className="row spread">
          <span className="badge"><span className="pulse-dot" /> Try it</span>
          <span className="muted" style={{ fontSize: "0.85rem" }}>
            {tab === "Flashcards" ? `Card ${(i % CARDS.length) + 1} of ${CARDS.length}` : tab === "Quiz" ? "Question 1 of 1" : "Cell Biology"}
          </span>
        </div>

        <div className="tabs demo-tabs" role="tablist" aria-label="Demo mode" onKeyDown={onTabKey} style={{ width: "100%" }}>
          {TABS.map((t) => (
            <button
              key={t}
              id={`demo-tab-${t}`}
              type="button"
              role="tab"
              className="tab"
              aria-selected={tab === t}
              tabIndex={tab === t ? 0 : -1}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="demo-stage" role="tabpanel" aria-labelledby={`demo-tab-${tab}`} key={tab}>
          {tab === "Quick Scan" && (
            <ul className="list demo-notes">
              {NOTES.map((n, k) => (
                <li key={n.term} className="demo-note" style={{ ["--i" as string]: k }}>
                  <span className="pulse-dot static" /> <strong className="key-term">{n.term}</strong>: {n.text}
                </li>
              ))}
            </ul>
          )}

          {tab === "Flashcards" && (
            <>
              <button
                type="button"
                className={`flashcard demo-card ${leaving ? `is-leaving leave-${leaving}` : ""}`}
                aria-pressed={flipped}
                aria-label={flipped ? `Answer: ${card.back}. Press to see the question.` : `Question: ${card.front}. Press to flip.`}
                onClick={() => setFlipped((f) => !f)}
                key={i}
              >
                <span className="flashcard-inner">
                  <span className="flashcard-face" aria-hidden="true">
                    <span className="stack" style={{ gap: 6, alignItems: "center" }}>
                      <strong style={{ fontSize: "1.5rem" }}>{card.front}</strong>
                      <span className="muted tap-hint" style={{ fontSize: "0.9rem" }}>
                        <Icon name="refresh" size={14} /> Tap to flip
                      </span>
                    </span>
                  </span>
                  <span className="flashcard-face flashcard-back" aria-hidden="true" style={{ fontSize: "1.05rem" }}>
                    {card.back}
                  </span>
                </span>
              </button>
              <div className="row demo-rate" style={{ justifyContent: "center" }} data-ready={flipped}>
                <button type="button" className="btn" disabled={!flipped || !!leaving} onClick={() => rate("MISSED")}>Missed</button>
                <button type="button" className="btn" disabled={!flipped || !!leaving} onClick={() => rate("SHAKY")}>Shaky</button>
                <button type="button" className="btn btn-primary" disabled={!flipped || !!leaving} onClick={() => rate("GOT_IT")}>Got it</button>
              </div>
            </>
          )}

          {tab === "Quiz" && (
            <div className="stack" style={{ gap: 10 }}>
              <strong>{QUIZ.prompt}</strong>
              {QUIZ.choices.map((c, k) => {
                const state = picked === null ? "" : k === QUIZ.answer ? "is-correct" : k === picked ? "is-wrong" : "is-dim";
                return (
                  <button key={c} type="button" className={`btn demo-choice ${state}`} onClick={() => answer(k)} aria-pressed={picked === k} disabled={picked !== null && k !== picked && k !== QUIZ.answer}>
                    <span>{c}</span>
                    {state === "is-correct" && <Icon name="check" size={18} />}
                    {state === "is-wrong" && <Icon name="x" size={18} />}
                  </button>
                );
              })}
              <p aria-live="polite" className={picked === null ? "hint" : picked === QUIZ.answer ? "success" : "error"} style={{ margin: 0 }}>
                {picked === null ? "Pick an answer. Grading happens instantly." : picked === QUIZ.answer ? "Correct! Linked to Page 3." : "Not quite. The answer is highlighted."}
                {picked !== null && (
                  <button type="button" className="btn btn-ghost" style={{ minHeight: 32, padding: "0 10px", marginLeft: 6 }} onClick={() => setPicked(null)}>
                    Try again
                  </button>
                )}
              </p>
            </div>
          )}
        </div>

        <div className="stack" style={{ gap: 6 }}>
          <span className="row spread muted" style={{ fontSize: "0.85rem", position: "relative" }}>
            <span>Biology Midterm</span>
            <span aria-live="polite">
              {mastery}% mastered
              {gain && gain.value !== 0 && (
                <span key={gain.id} className={`gain ${gain.value > 0 ? "up" : "down"}`} aria-hidden="true">
                  {gain.value > 0 ? `+${gain.value}` : gain.value}%
                </span>
              )}
            </span>
          </span>
          <div className="track" role="progressbar" aria-valuenow={mastery} aria-valuemin={0} aria-valuemax={100} aria-label="Mastery">
            <span style={{ width: `${mastery}%` }} />
          </div>
        </div>
      </div>

      <div className="glass float-chip row" style={{ gap: 10 }} aria-hidden="true" key={card.source}>
        <span className="brand-mark" style={{ width: 34, height: 34 }}><Icon name="external" size={16} /></span>
        <span>
          <strong>{tab === "Quiz" ? "Page 3" : card.source}</strong>
          <br />
          <span className="muted" style={{ fontSize: "0.85rem" }}>Jump to source</span>
        </span>
      </div>
    </div>
  );
}
