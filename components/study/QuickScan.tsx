import type { ReactNode } from "react";
import type { ReviewerDetail } from "@/lib/reviewer/service";

type Section = ReviewerDetail["sections"][number];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Bold every key term occurrence inside a line. */
export function highlight(text: string, terms: string[]): ReactNode {
  const usable = terms.filter((t) => t.trim().length > 1);
  if (usable.length === 0) return text;
  const re = new RegExp(`(${usable.map(escape).sort((a, b) => b.length - a.length).join("|")})`, "gi");
  return text.split(re).map((part, i) => (i % 2 === 1 ? <strong key={i} className="key-term">{part}</strong> : part));
}

export function QuickScan({ sections, calm = false }: { sections: Section[]; calm?: boolean }) {
  return (
    <div className="stack" style={{ gap: calm ? 32 : 20 }}>
      {sections.map((s) => (
        <article key={s.id} className="panel reading" aria-labelledby={`qs-${s.id}`}>
          <h2 id={`qs-${s.id}`}>{s.title}</h2>
          {s.body.summary && <p className="section-summary">{highlight(s.body.summary, s.body.keyTerms)}</p>}
          {s.body.bullets.length > 0 && (
            <ul>
              {s.body.bullets.map((b, i) => (
                <li key={i}>{highlight(b, s.body.keyTerms)}</li>
              ))}
            </ul>
          )}
          {!calm && s.body.formulas.length > 0 && (
            <div className="row" aria-label="Formulas">
              {s.body.formulas.map((f, i) => (
                <span key={i}>
                  <code className="formula">{f.right ? `${f.left} = ${f.right}` : f.left}</code>
                  {f.meaning && <span className="formula-meaning">{f.meaning}</span>}
                </span>
              ))}
            </div>
          )}
        </article>
      ))}
    </div>
  );
}
