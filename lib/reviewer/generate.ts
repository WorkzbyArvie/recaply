// Rule-based reviewer generator (fallback when no AI key): pure + deterministic (tested in scripts/check-loop4.ts).
// The AI path (ai.ts) produces the same SectionDraft shape, with study items attached as body.items.

export type SourceKindValue = "SLIDE" | "PAGE" | "PHOTO";
export type StudyItemTypeValue = "FLASHCARD" | "MULTIPLE_CHOICE" | "TRUE_FALSE" | "SHORT_RECALL";

export type Definition = { term: string; definition: string; sourceBlockId?: string };
export type Formula = { left: string; right: string; meaning?: string; sourceBlockId?: string };
export type SectionBody = {
  summary?: string;
  bullets: string[];
  keyTerms: string[];
  definitions: Definition[];
  formulas: Formula[];
  explanation: string;
  examples: string[];
  /** AI-authored study items. Server-only: stripped before a body is sent to the browser. */
  items?: ItemDraft[];
};

export type SourceInput = { id: string; assetId: string; sourceKind: SourceKindValue; sourceIndex: number; text: string };
export type SectionDraft = { title: string; body: SectionBody; sourceBlockIds: string[] };

export type Answer =
  | { kind: "text"; text: string }
  | { kind: "choice"; index: number }
  | { kind: "bool"; value: boolean }
  | { kind: "recall"; accepted: string[] };

export type ItemDraft = {
  type: StudyItemTypeValue;
  prompt: string;
  choices: string[] | null;
  answer: Answer;
  explanation: string | null;
  sourceBlockId: string | null;
};

const KIND_LABEL: Record<SourceKindValue, string> = { SLIDE: "Slide", PAGE: "Page", PHOTO: "Photo" };
const PRONOUN_START = /^(it|this|that|these|those|there|they|he|she|we|you|i|which|what|here)\b/i;
const SEPARATOR_DEF = /^([^:–—=]{2,60}?)\s*(?::|—|–|\s-\s)\s*(.{3,})$/;
const VERB_DEF = /^(.{2,60}?)\s+(?:is defined as|refers to|is an?|is the|are the|means|occurs when|is when)\s+(.{3,})$/i;
/** Lines that open a clause rather than name a term ("If everyone…", "But if…"). */
const CLAUSE_START = /^(if|but|and|or|so|when|because|each|every|since|although|while|as|for|to|in|on|at|by|with|from|no|not)\b/i;
/** Learning-objective verbs and admin labels look like "Term: text" but aren't definitions. */
const NOT_A_TERM = /^(time allotment|duration|prerequisites?|examine|identify|establish|connect|introduce|define|distinguish|analy[sz]e|explain|describe|evaluate|critically|compare|discuss|list|apply|students?)\b/i;
const DANGLING_END =/\b(of|and|or|the|a|an|to|in|on|for|with|by|as|from|that)$/i;
/** Course-material labels that aren't topics: "2 · PUBLIC GOODS", "MODULE OVERVIEW", "Lesson 3". */
const EYEBROW = /^(\d*\s*·|module\b|lesson\s+\d|chapter\s+\d|unit\s+\d|part\s+\d|a\s+module\b)/i;
const FORMULA = /^([^=]{1,60}?)\s*=\s*([^=]{1,80})$/;
const EXAMPLE = /^(e\.g\.|example|for example|for instance|ex\.)/i;
const MATHY = /[0-9+\-*/^×÷√()]|^[A-Za-z]{1,3}$|\b[A-Za-z]\s*[A-Za-z]\b/;

export function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

const clean = (s: string) => s.replace(/^[\s•▪◦●\-*–\d.)]+(?=\S)/, "").replace(/\s+/g, " ").trim();
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const stripEnd = (s: string) => s.replace(/[.;,]+$/, "");

function asDefinition(line: string): Definition | null {
  const m = SEPARATOR_DEF.exec(line) ?? VERB_DEF.exec(line);
  if (!m) return null;
  const term = stripEnd(m[1]!.trim());
  const definition = capFirst(stripEnd(m[2]!.trim()));
  // A definition only counts when it reads like one: a short capitalised noun phrase + a full explanation.
  if (words(term) > 5 || !/^\p{Lu}/u.test(term) || NOT_A_TERM.test(term) || PRONOUN_START.test(term) || CLAUSE_START.test(term) || DANGLING_END.test(term)) return null;
  if (words(definition) < 4 || /^[\d\W]+$/.test(term) || DANGLING_END.test(definition)) return null; // cut-off wraps
  return { term, definition };
}

/** "THE FREE-RIDER PROBLEM" -> "The Free-Rider Problem"; mixed-case titles are kept as written. */
function titleCase(s: string): string {
  if (s !== s.toUpperCase()) return s;
  const small = new Set(["a", "an", "and", "as", "at", "by", "for", "in", "of", "on", "or", "the", "to", "vs"]);
  let n = 0; // word index (not character offset) so the first word is always capitalised
  return s.toLowerCase().replace(/[\p{L}'’]+/gu, (w: string) => (n++ > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)));
}

function asFormula(line: string): Formula | null {
  const m = FORMULA.exec(line);
  if (!m) return null;
  const left = m[1]!.trim();
  const right = stripEnd(m[2]!.trim());
  return words(left) <= 4 && MATHY.test(left + right) ? { left, right } : null;
}

/** One section per slide / page / photo, in source order. */
export function draftSections(blocks: SourceInput[]): SectionDraft[] {
  const groups: SourceInput[][] = [];
  for (const b of blocks) {
    const last = groups.at(-1)?.[0];
    if (last && last.assetId === b.assetId && last.sourceIndex === b.sourceIndex) groups.at(-1)!.push(b);
    else groups.push([b]);
  }
  return groups.map((group) => {
    const lines = group.flatMap((b) =>
      b.text.split(/\n+/).map(clean).filter((l) => l.length > 0).map((text) => ({ text, blockId: b.id })),
    );
    const first = group[0]!;
    // Drop course labels ("2 · PUBLIC GOODS"), then take the first short line as the topic title.
    let topic: string | undefined;
    while (lines.length > 1 && EYEBROW.test(lines[0]!.text)) {
      const label = lines.shift()!.text; // always consume, even once a topic is known
      topic ??= label.replace(/^\d*\s*·\s*/, "");
    }
    const titleLine = lines.length > 1 && lines[0]!.text.length <= 80 && !asDefinition(lines[0]!.text) ? lines.shift() : undefined;
    const title = titleCase(titleLine?.text ?? topic ?? `${KIND_LABEL[first.sourceKind]} ${first.sourceIndex}`);

    const body: SectionBody = { bullets: [], keyTerms: [], definitions: [], formulas: [], explanation: "", examples: [] };
    for (const { text, blockId } of lines) {
      const formula = asFormula(text);
      if (formula) {
        body.formulas.push({ ...formula, sourceBlockId: blockId });
        continue;
      }
      if (EXAMPLE.test(text)) {
        body.examples.push(text);
        continue;
      }
      const def = asDefinition(text);
      if (def && !body.definitions.some((d) => d.term.toLowerCase() === def.term.toLowerCase())) {
        body.definitions.push({ ...def, sourceBlockId: blockId });
      }
      if (words(text) < 3 && !def) continue; // stray labels ("RIVAL", "₱6,000") aren't study points
      body.bullets.push(text.length > 300 ? `${text.slice(0, 297)}…` : text);
    }
    body.keyTerms = body.definitions.map((d) => d.term);
    body.explanation = lines.map((l) => l.text).join(" ");
    return { title, body, sourceBlockIds: [...new Set(group.map((b) => b.id))] };
  });
}

/** Study items for one section. `pool` = all definitions in the reviewer (distractor source). */
export function draftItems(body: SectionBody, pool: Definition[], seed = 0): ItemDraft[] {
  if (body.items?.length) return seed ? body.items.map((it) => reshuffle(it, seed)) : body.items;
  const items: ItemDraft[] = [];
  const others = (d: Definition) =>
    [...new Map(pool.filter((p) => p.definition !== d.definition).map((p) => [p.definition, p])).values()]
      .sort((a, b) => fnv(a.term + d.term + seed) - fnv(b.term + d.term + seed));

  for (const d of body.definitions) {
    const src = d.sourceBlockId ?? null;
    const explanation = `${d.term}: ${d.definition}`;
    const h = fnv(d.term + seed);
    items.push({ type: "FLASHCARD", prompt: d.term, choices: null, answer: { kind: "text", text: d.definition }, explanation: null, sourceBlockId: src });
    items.push({
      type: "SHORT_RECALL",
      prompt: `Which term matches: "${d.definition}"?`,
      choices: null,
      answer: { kind: "recall", accepted: [d.term] },
      explanation,
      sourceBlockId: src,
    });
    const distractors = others(d);
    const falseDef = distractors[0];
    const isTrue = !falseDef || h % 2 === 0;
    items.push({
      type: "TRUE_FALSE",
      prompt: `True or false: ${d.term} — ${isTrue ? d.definition : falseDef.definition}`,
      choices: null,
      answer: { kind: "bool", value: isTrue },
      explanation,
      sourceBlockId: src,
    });
    if (distractors.length >= 3) {
      const correctAt = h % 4;
      const choices = distractors.slice(0, 3).map((x) => x.definition);
      choices.splice(correctAt, 0, d.definition);
      items.push({
        type: "MULTIPLE_CHOICE",
        prompt: `Which best describes ${d.term}?`,
        choices,
        answer: { kind: "choice", index: correctAt },
        explanation,
        sourceBlockId: src,
      });
    }
  }
  for (const f of body.formulas) {
    items.push({
      type: "FLASHCARD",
      prompt: `${f.left} = ?`,
      choices: null,
      answer: { kind: "text", text: f.right },
      explanation: null,
      sourceBlockId: f.sourceBlockId ?? null,
    });
  }
  return items;
}

const LIMITS = { list: 200, item: 2000, explanation: 20000 };
const strList = (v: unknown, max = LIMITS.item) =>
  Array.isArray(v) && v.length <= LIMITS.list && v.every((s) => typeof s === "string" && s.length <= max) ? (v as string[]) : null;

/** Validates a user-edited section body (override). Source links are optional in overrides. */
export function parseSectionBody(v: unknown): SectionBody | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  const bullets = strList(o.bullets);
  const keyTerms = strList(o.keyTerms, 200);
  const examples = strList(o.examples);
  const pairs = <K extends string>(x: unknown, a: K, b: K) =>
    Array.isArray(x) && x.length <= LIMITS.list &&
    x.every((p) => typeof p === "object" && p !== null && typeof p[a] === "string" && typeof p[b] === "string" && p[a].length <= LIMITS.item && p[b].length <= LIMITS.item)
      ? (x as Record<K, string>[]).map((p) => ({ [a]: p[a], [b]: p[b] }) as Record<K, string>)
      : null;
  const definitions = pairs(o.definitions, "term", "definition");
  const formulas = pairs(o.formulas, "left", "right");
  if (!bullets || !keyTerms || !examples || !definitions || !formulas) return null;
  if (typeof o.explanation !== "string" || o.explanation.length > LIMITS.explanation) return null;
  return {
    bullets,
    keyTerms,
    examples,
    definitions: definitions as Definition[],
    formulas: formulas as Formula[],
    explanation: o.explanation,
  };
}

/** "New quiz" for AI-authored items: deterministic re-order of MCQ options, answer index kept in sync. */
function reshuffle(item: ItemDraft, seed: number): ItemDraft {
  if (item.type !== "MULTIPLE_CHOICE" || !item.choices || item.answer.kind !== "choice") return item;
  const correct = item.choices[item.answer.index];
  const choices = [...item.choices].sort((a, b) => fnv(a + seed + item.prompt) - fnv(b + seed + item.prompt));
  return { ...item, choices, answer: { kind: "choice", index: choices.indexOf(correct!) } };
}
