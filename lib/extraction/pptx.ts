import { unzipSync } from "fflate";
import { ExtractionError, type ParseResult } from "./types.ts";

const decode = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");

export function parsePptx(buf: Uint8Array): ParseResult {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(buf, { filter: (f) => /^ppt\/slides\/slide\d+\.xml$/.test(f.name) });
  } catch {
    throw new ExtractionError("CORRUPT_FILE", "This presentation can't be opened. It may be corrupt or password-protected.");
  }
  const slides = Object.keys(files)
    .map((name) => ({ name, n: Number(/slide(\d+)\.xml$/.exec(name)?.[1]) }))
    .sort((a, b) => a.n - b.n);
  if (slides.length === 0) throw new ExtractionError("CORRUPT_FILE", "No slides were found in this presentation.");

  const td = new TextDecoder();
  const blocks: ParseResult["blocks"] = [];
  const unitsFailed: number[] = [];
  slides.forEach(({ name }, i) => {
    const xml = td.decode(files[name]);
    const paras = (xml.match(/<a:p[ >][\s\S]*?<\/a:p>/g) ?? [])
      .map((p) => [...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => decode(m[1] ?? "")).join("").trim())
      .filter(Boolean);
    if (paras.length === 0) unitsFailed.push(i + 1);
    else blocks.push({ sourceKind: "SLIDE", sourceIndex: i + 1, blockOrder: 0, text: paras.join("\n"), ocrConfidence: null });
  });
  if (blocks.length === 0) throw new ExtractionError("NO_TEXT", "These slides have no readable text. If they are images, upload them as photos.");
  return { blocks, unitsTotal: slides.length, unitsFailed };
}
