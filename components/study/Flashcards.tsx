"use client";

import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/icons";
import { api } from "@/lib/api-client";
import { jumpToSource, sourceLabel } from "./jumpToSource";

type Card = {
  id: string;
  front: string;
  back: string;
  mastery: number;
  source: { assetId: string; sourceKind: string; sourceIndex: number } | null;
};
type Rating = "GOT_IT" | "SHAKY" | "MISSED";
const RATINGS: { value: Rating; label: string }[] = [
  { value: "MISSED", label: "Missed" },
  { value: "SHAKY", label: "Shaky" },
  { value: "GOT_IT", label: "Got it" },
];

export function Flashcards({ reviewerId }: { reviewerId: string }) {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await api<{ cards: Card[] }>(`/api/reviewers/${reviewerId}/flashcards?limit=20`);
      setCards(res.cards);
      setIndex(0);
      setFlipped(false);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [reviewerId]);
  useEffect(() => void load(), [load]);

  async function rate(rating: Rating) {
    const card = cards?.[index];
    if (!card) return;
    setBusy(true);
    try {
      await api(`/api/reviewers/${reviewerId}/flashcards`, { body: { studyItemId: card.id, rating } });
      setFlipped(false);
      setIndex((i) => i + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p role="alert" className="error">{error}</p>;
  if (!cards) return <p className="muted" aria-busy="true">Loading cards…</p>;
  if (cards.length === 0) return <div className="panel muted">No flashcards yet. Sections need terms with definitions to make cards.</div>;

  const done = index >= cards.length;
  const card = cards[index];
  return (
    <div className="stack" style={{ alignItems: "center", gap: 24 }}>
      <div style={{ width: "100%", maxWidth: 560 }} className="stack">
        <span className="muted">
          {done ? "Session complete" : `Card ${index + 1} of ${cards.length}. Weakest first`}
        </span>
        <div className="track" role="progressbar" aria-valuemin={0} aria-valuemax={cards.length} aria-valuenow={index} aria-label="Deck progress">
          <span style={{ width: `${(index / cards.length) * 100}%` }} />
        </div>
      </div>

      {done || !card ? (
        <div className="card stack" style={{ alignItems: "center" }}>
          <p>Nice work! Ratings are saved, and shaky cards will come back first next time.</p>
          <button type="button" className="btn btn-primary" onClick={load}>
            <Icon name="refresh" /> Study again
          </button>
        </div>
      ) : (
        <>
          <button
            type="button"
            className="flashcard"
            aria-pressed={flipped}
            aria-label={flipped ? `Answer: ${card.back}. Press to show the question.` : `Question: ${card.front}. Press to reveal the answer.`}
            onClick={() => setFlipped((f) => !f)}
          >
            <span className="flashcard-inner">
              <span className="flashcard-face" aria-hidden="true">
                <strong>{card.front}</strong>
              </span>
              <span className="flashcard-face flashcard-back" aria-hidden="true">
                {card.back}
              </span>
            </span>
          </button>
          <p className="hint">Tap the card or press Enter to flip.</p>
          <div className="row" style={{ justifyContent: "center" }} aria-label="How well did you know it?">
            {RATINGS.map((r) => (
              <button key={r.value} type="button" className={r.value === "GOT_IT" ? "btn btn-primary" : "btn"} disabled={!flipped || busy} onClick={() => rate(r.value)}>
                {r.label}
              </button>
            ))}
          </div>
          {card.source && (
            <button type="button" className="btn btn-ghost" onClick={() => jumpToSource(card.source!).catch((e: Error) => setError(e.message))}>
              <Icon name="external" size={16} /> {sourceLabel(card.source)}
            </button>
          )}
        </>
      )}
    </div>
  );
}
