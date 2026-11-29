// Layout-aware text reconstruction for PDF pages (pure; tested in scripts/check-loop3.ts).
// PDF text is a bag of positioned fragments, so reading order and word breaks are rebuilt from coordinates.

export type Fragment = { str: string; x: number; y: number; width: number; size: number };
type Seg = { text: string; x0: number; x1: number; y: number; size: number };
export type Line = { text: string; size: number; y: number; x: number };

const median = (xs: number[]) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

/** "M O D U L E O V E R V I E W" -> "MODULEOVERVIEW" (word breaks restored later by segmentTracked). */
const untrack = (s: string) => {
  const tokens = s.trim().split(/\s+/);
  const singles = tokens.filter((t) => t.length === 1).length;
  return tokens.length >= 4 && singles / tokens.length >= 0.7 ? tokens.join("") : s;
};

/** Split fragments on one baseline into segments; a wide horizontal gap means a different column/box. */
function lineSegments(frags: Fragment[]): Seg[] {
  const parts = frags.map((f) => ({ ...f, str: untrack(f.str) })).sort((a, b) => a.x - b.x);
  const size = median(parts.map((p) => p.size)) || 10;
  const segs: Seg[] = [];
  for (const p of parts) {
    const cur = segs.at(-1);
    const gap = cur ? p.x - cur.x1 : Infinity;
    const loneNumber = cur && /^\d{1,2}$/.test(cur.text) && gap > size * 0.8; // list badge, not part of the sentence
    if (cur && gap < size * 2.5 && !loneNumber) {
      const space = gap > size * 0.18 && !cur.text.endsWith(" ") && !p.str.startsWith(" ");
      cur.text += (space ? " " : "") + p.str;
      cur.x1 = Math.max(cur.x1, p.x + p.width);
    } else {
      segs.push({ text: p.str, x0: p.x, x1: p.x + p.width, y: p.y, size: p.size || size });
    }
  }
  return segs.map((s) => ({ ...s, text: s.text.replace(/\s+/g, " ").trim() })).filter((s) => s.text);
}

/**
 * Recursive XY-cut: split the region at a clear vertical gutter (columns) or horizontal gap (blocks),
 * then read each part top-to-bottom. Narrow slivers (bullet numbers, icons) are never split off.
 */
function readingOrder(segs: Seg[], depth = 0): Seg[] {
  if (segs.length <= 1 || depth > 8) return [...segs].sort((a, b) => b.y - a.y || a.x0 - b.x0);
  const size = median(segs.map((s) => s.size)) || 10;
  const minX = Math.min(...segs.map((s) => s.x0));
  const maxX = Math.max(...segs.map((s) => s.x1));
  const width = maxX - minX;

  // Vertical gutter: an x no segment crosses, with enough content width on both sides.
  const edges = [...new Set(segs.map((s) => s.x1))].sort((a, b) => a - b);
  let best: { x: number; gap: number } | null = null;
  for (const e of edges) {
    const nextStart = Math.min(...segs.filter((s) => s.x0 >= e).map((s) => s.x0));
    if (!Number.isFinite(nextStart)) continue;
    const crosses = segs.some((s) => s.x0 < e && s.x1 > e) || segs.some((s) => s.x0 < nextStart && s.x1 > nextStart && s.x0 < e);
    const gap = nextStart - e;
    const leftW = e - minX;
    const rightW = maxX - nextStart;
    if (!crosses && gap >= size * 1.2 && leftW >= width * 0.18 && rightW >= width * 0.18 && (!best || gap > best.gap)) {
      best = { x: e + gap / 2, gap };
    }
  }
  if (best) {
    const split = best.x;
    return [...readingOrder(segs.filter((s) => s.x1 <= split), depth + 1), ...readingOrder(segs.filter((s) => s.x0 >= split), depth + 1)];
  }

  // Horizontal gap: separate stacked blocks so a full-width title is read before the columns under it.
  const byY = [...segs].sort((a, b) => b.y - a.y);
  let cut = -1;
  let cutGap = size * 1.6;
  for (let i = 1; i < byY.length; i++) {
    const gap = byY[i - 1]!.y - byY[i]!.y;
    if (gap > cutGap) {
      cutGap = gap;
      cut = i;
    }
  }
  if (cut > 0) return [...readingOrder(byY.slice(0, cut), depth + 1), ...readingOrder(byY.slice(cut), depth + 1)];
  return byY.sort((a, b) => b.y - a.y || a.x0 - b.x0);
}

/** Fragments -> ordered visual lines (column-aware). */
export function buildLines(frags: Fragment[]): Line[] {
  const sorted = frags.filter((f) => f.str.trim().length > 0).sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Fragment[][] = [];
  for (const f of sorted) {
    const row = rows.at(-1);
    const ref = row?.[0];
    if (row && ref && Math.abs(ref.y - f.y) < Math.max(ref.size, f.size) * 0.45) row.push(f);
    else rows.push([f]);
  }
  return readingOrder(rows.flatMap(lineSegments)).map((s) => ({ text: s.text, size: s.size, y: s.y, x: s.x0 }));
}

const SENTENCE_END = /[.!?:;)"”’]$/;
const BULLET_START = /^([•▪◦●\-–*✓✗→]|\d+[.)]\s|[A-Za-z][.)]\s)/;

/**
 * Merge wrapped lines into paragraphs: same style, directly below, previous line didn't end a sentence,
 * and the new line isn't a bullet. Lone list numbers ("1") attach to the following line.
 */
export function mergeLines(lines: Line[]): string[] {
  const paras: Line[] = [];
  for (const l of lines) {
    const prev = paras.at(-1);
    // A circled list number vertically centred on a 2-line item sits just below that item's first line.
    if (prev && /^\d{1,2}$/.test(l.text) && !/^\d/.test(prev.text) && prev.y - l.y > 0 && prev.y - l.y < prev.size * 1.6) {
      prev.text = `${l.text}. ${prev.text}`;
      continue;
    }
    if (prev && /^\d{1,2}$/.test(prev.text) && Math.abs(prev.y - l.y) < l.size * 2) {
      prev.text = `${prev.text}. ${l.text}`; // "1" + "Establish…" -> "1. Establish…"
      Object.assign(prev, { size: l.size, y: l.y, x: l.x });
      continue;
    }
    const sameStyle = prev && Math.abs(prev.size - l.size) <= Math.max(0.6, prev.size * 0.08);
    const closeBelow = prev && prev.y - l.y > 0 && prev.y - l.y < l.size * 2.2;
    const aligned = prev && Math.abs(prev.x - l.x) < l.size * 3;
    const continues =
      prev && sameStyle && closeBelow && aligned && !SENTENCE_END.test(prev.text) && !BULLET_START.test(l.text) &&
      (/^[\p{Ll}(“"‘'—–,]/u.test(l.text) || prev.text.length > 40 || /\b(and|or|of|the|to|for|in|with|a|an|&)$/i.test(prev.text)); // "Market Failure and" + "Government Intervention"
    if (prev && continues) {
      prev.text = prev.text.endsWith("-") ? prev.text.slice(0, -1) + l.text : `${prev.text} ${l.text}`;
      prev.y = l.y;
    } else paras.push({ ...l });
  }
  return paras.map((p) => p.text);
}

const lineKey = (s: string) => s.replace(/\d+/g, "#").replace(/\s+/g, " ").trim().toLowerCase();

/** Lines repeated on most pages (running headers/footers like "PUBLIC FINANCE · LESSON 3 4"). */
export function repeatedLines(pages: string[][], minShare = 0.5): Set<string> {
  const counts = new Map<string, number>();
  for (const page of pages) for (const k of new Set(page.map(lineKey))) counts.set(k, (counts.get(k) ?? 0) + 1);
  const limit = Math.max(3, Math.ceil(pages.length * minShare));
  return new Set([...counts].filter(([, n]) => n >= limit).map(([k]) => k));
}

export const isRepeated = (line: string, repeated: Set<string>) => repeated.has(lineKey(line));

// Function words + frequent heading words; the rest of the vocabulary comes from the document itself.
const COMMON = (
  "a an and as at be by for from in is it of on or the to vs with this that its s our your how why what when who " +
  "overview introduction summary objectives objective lesson module unit chapter part section topic concept concepts " +
  "logical sequence learning key terms definition definitions example examples case study review questions answer " +
  "response limits synthesis conclusion background theory practice analysis framework model principles basics"
).split(" ");

/** Vocabulary from the document itself, used to re-split tracked headings. Collapsed caps runs are excluded. */
export function documentVocab(texts: string[]): Set<string> {
  const v = new Set(COMMON);
  for (const t of texts) {
    for (const w of t.match(/\p{L}{2,}/gu) ?? []) {
      if (w.length >= 6 && w === w.toUpperCase()) continue; // likely a collapsed heading, not a real word
      v.add(w.toLowerCase());
    }
  }
  return v;
}

/**
 * Restore word breaks in collapsed all-caps runs ("MODULEOVERVIEW" -> "MODULE OVERVIEW") by dynamic programming:
 * known words cost 1, an unknown piece (3-14 letters) costs 4 + 0.3/letter, so known splits win but one new word doesn't block it.
 * The split is kept only when most of the run is covered by known words.
 */
export function segmentTracked(text: string, vocab: Set<string>): string {
  // Partly-tracked caps ("IN FOR M A T IO N"): 5+ short caps tokens averaging <= 2.6 letters are one run.
  const joined = text.replace(/(?:\b\p{Lu}{1,4}\b[ '’]?){5,}/gu, (seq) => {
    const toks = seq.trim().split(/\s+/);
    return toks.reduce((n, t) => n + t.length, 0) / toks.length <= 2.6 ? toks.join("") + (seq.endsWith(" ") ? " " : "") : seq;
  });
  return joined.replace(/[\p{Lu}'’]{6,}/gu, (run) => {
    const lower = run.toLowerCase();
    const n = lower.length;
    type Best = { cost: number; parts: string[]; known: number };
    const best: (Best | null)[] = Array(n + 1).fill(null);
    best[0] = { cost: 0, parts: [], known: 0 };
    for (let i = 1; i <= n; i++) {
      for (let j = Math.max(0, i - 20); j < i; j++) {
        const prev = best[j];
        if (!prev) continue;
        const piece = lower.slice(j, i);
        const bare = piece.replace(/['’]/g, "");
        const known = vocab.has(bare) || /^['’]s$/.test(piece);
        if (!known && (bare.length < 3 || bare.length > 14)) continue;
        const cand = { cost: prev.cost + (known ? 1 : 4 + bare.length * 0.3), parts: [...prev.parts, run.slice(j, i)], known: prev.known + (known ? piece.length : 0) };
        if (!best[i] || cand.cost < best[i]!.cost) best[i] = cand;
      }
    }
    const b = best[n];
    if (!b || b.parts.length < 2 || b.known / n < 0.6) return run;
    return b.parts.join(" ").replace(/ (['’]S)\b/g, "$1");
  });
}
