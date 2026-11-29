import { notFound, redirect } from "next/navigation";
import { getAuthUserId } from "@/lib/auth/session";
import { db } from "@/lib/db";
import type { Answer } from "@/lib/reviewer/generate";
import { getReviewerDetail } from "@/lib/reviewer/service";
import { isUuid } from "@/lib/uploads";
import { PrintToolbar } from "@/components/study/PrintToolbar";

export const metadata = { title: "Export" };

const LABEL = { SLIDE: "Slide", PAGE: "Page", PHOTO: "Photo" } as const;

function answerText(a: Answer, choices: unknown): string {
  if (a.kind === "choice") return `${String.fromCharCode(65 + a.index)}. ${Array.isArray(choices) ? String(choices[a.index]) : ""}`;
  if (a.kind === "bool") return a.value ? "True" : "False";
  if (a.kind === "recall") return a.accepted.join(" / ");
  return a.text;
}

/** Print-ready reviewer (owner only). The browser's "Save as PDF" turns it into a file. */
export default async function PrintReviewer({ params }: { params: Promise<{ reviewerId: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) redirect("/login");
  const { reviewerId } = await params;
  const reviewer = isUuid(reviewerId) ? await getReviewerDetail(userId, reviewerId) : null;
  if (!reviewer) notFound();

  // Answer keys are included in the owner's own export, but never in the study API.
  const items = await db.studyItem.findMany({
    where: { userId, reviewerId },
    select: { id: true, sectionId: true, type: true, prompt: true, choices: true, answer: true, explanation: true },
    orderBy: { createdAt: "asc" },
  });
  const order = new Map(reviewer.sections.map((s, i) => [s.id, i]));
  items.sort((a, b) => (order.get(a.sectionId ?? "") ?? 0) - (order.get(b.sectionId ?? "") ?? 0));
  const cards = items.filter((i) => i.type === "FLASHCARD");
  const questions = items.filter((i) => i.type !== "FLASHCARD");
  const generated = new Date().toLocaleDateString("en", { year: "numeric", month: "long", day: "numeric" });

  return (
    <div className="print-shell">
      <PrintToolbar reviewerId={reviewer.id} />
      <article className="print-doc">
        <header className="print-cover">
          <p className="eyebrow">Recaply reviewer{reviewer.subject ? ` · ${reviewer.subject}` : ""}</p>
          <h1>{reviewer.title}</h1>
          <p className="muted">
            From {reviewer.files.map((f) => f.originalName).join(", ")} · {reviewer.sections.length} topics · {cards.length} flashcards ·{" "}
            {questions.length} practice questions · {generated}
          </p>
          <nav aria-label="Contents" className="print-toc">
            <h2>Contents</h2>
            <ol>
              {reviewer.sections.map((s) => (
                <li key={s.id}><a href={`#s-${s.id}`}>{s.title}</a></li>
              ))}
              {cards.length > 0 && <li><a href="#flashcards">Flashcards</a></li>}
              {questions.length > 0 && <li><a href="#practice">Practice questions &amp; answer key</a></li>}
            </ol>
          </nav>
        </header>

        {reviewer.sections.map((s, n) => (
          <section key={s.id} id={`s-${s.id}`} className="print-section">
            <h2>{n + 1}. {s.title}</h2>
            {s.body.summary && <p className="print-summary">{s.body.summary}</p>}
            {s.body.bullets.length > 0 && (
              <ul>{s.body.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>
            )}
            {s.body.definitions.length > 0 && (
              <dl className="print-defs">
                {s.body.definitions.map((d, i) => (
                  <div key={i}><dt>{d.term}</dt><dd>{d.definition}</dd></div>
                ))}
              </dl>
            )}
            {s.body.formulas.length > 0 && (
              <ul className="print-formulas">
                {s.body.formulas.map((f, i) => (
                  <li key={i}><code>{f.right ? `${f.left} = ${f.right}` : f.left}</code>{f.meaning ? ` — ${f.meaning}` : ""}</li>
                ))}
              </ul>
            )}
            {s.body.examples.length > 0 && (
              <>
                <h3>Examples</h3>
                <ul>{s.body.examples.map((e, i) => <li key={i}>{e}</li>)}</ul>
              </>
            )}
            {s.citations.length > 0 && (
              <p className="print-source">
                Source: {[...new Set(s.citations.map((c) => `${LABEL[c.sourceKind]} ${c.sourceIndex}`))].join(", ")}
              </p>
            )}
          </section>
        ))}

        {cards.length > 0 && (
          <section id="flashcards" className="print-section print-break">
            <h2>Flashcards</h2>
            <table className="print-cards">
              <thead><tr><th scope="col">Front</th><th scope="col">Back</th></tr></thead>
              <tbody>
                {cards.map((c) => (
                  <tr key={c.id}><td>{c.prompt}</td><td>{(c.answer as Answer).kind === "text" ? (c.answer as { text: string }).text : ""}</td></tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {questions.length > 0 && (
          <>
            <section id="practice" className="print-section print-break">
              <h2>Practice questions</h2>
              <ol className="print-questions">
                {questions.map((q) => (
                  <li key={q.id}>
                    <p>{q.type === "TRUE_FALSE" ? `True or false: ${q.prompt.replace(/^True or false:\s*/i, "")}` : q.prompt}</p>
                    {Array.isArray(q.choices) && (
                      <ol type="A">{(q.choices as string[]).map((c, i) => <li key={i}>{c}</li>)}</ol>
                    )}
                    {q.type === "SHORT_RECALL" && <p className="print-blank">Answer: ________________________</p>}
                  </li>
                ))}
              </ol>
            </section>
            <section className="print-section print-break">
              <h2>Answer key</h2>
              <ol className="print-answers">
                {questions.map((q) => (
                  <li key={q.id}>
                    <strong>{answerText(q.answer as Answer, q.choices)}</strong>
                    {q.explanation ? ` — ${q.explanation}` : ""}
                  </li>
                ))}
              </ol>
            </section>
          </>
        )}
      </article>
    </div>
  );
}
