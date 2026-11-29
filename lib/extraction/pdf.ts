import { getDocumentProxy, renderPageAsImage } from "unpdf";
import { ocrBlocks, prepareForOcr } from "./image.ts";
import { buildLines, documentVocab, isRepeated, mergeLines, repeatedLines, segmentTracked, type Fragment } from "./layout.ts";
import { ExtractionError, type ParseResult } from "./types.ts";

/** Pages with fewer real characters than this are treated as images (slides exported as pictures, scans). */
const MIN_TEXT_CHARS = 20;
/** Render scale for OCR: ~2.5x gives tesseract enough pixels for slide-sized text without huge memory use. */
const OCR_SCALE = 2.5;
/** shortcut: caps OCR work per file so one huge scan can't monopolise the worker; raise or chunk jobs if longer scans are common. */
export const MAX_OCR_PAGES = 60;

type TextPage = { n: number; lines: string[] };

export async function parsePdf(buf: Uint8Array): Promise<ParseResult> {
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdf = await getDocumentProxy(new Uint8Array(buf));
  } catch (err) {
    if ((err as { name?: string }).name === "PasswordException") {
      throw new ExtractionError("PASSWORD_PROTECTED", "This PDF is password-protected. Remove the password and upload it again.");
    }
    throw new ExtractionError("CORRUPT_FILE", "This PDF can't be opened. It may be corrupt.");
  }

  // Pass 1: rebuild each page's text from positioned fragments; collect pages needing OCR.
  const textPages: TextPage[] = [];
  const ocrNeeded: number[] = [];
  const unitsFailed: number[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    try {
      const content = await (await pdf.getPage(n)).getTextContent();
      const frags: Fragment[] = content.items.flatMap((it) =>
        "str" in it
          ? [{ str: it.str, x: it.transform[4] as number, y: it.transform[5] as number, width: it.width, size: Math.hypot(it.transform[2] as number, it.transform[3] as number) || it.height }]
          : [],
      );
      const lines = mergeLines(buildLines(frags));
      if (lines.join("").replace(/\s/g, "").length >= MIN_TEXT_CHARS) textPages.push({ n, lines });
      else ocrNeeded.push(n);
    } catch {
      unitsFailed.push(n); // partial-page recovery: skip the bad page, keep the rest
    }
  }

  // Pass 2: document-level cleanup — drop running headers/footers, restore word breaks in tracked headings.
  const repeated = repeatedLines(textPages.map((p) => p.lines));
  const vocab = documentVocab(textPages.flatMap((p) => p.lines));
  const blocks: ParseResult["blocks"] = [];
  for (const p of textPages) {
    const text = p.lines
      .filter((l) => !isRepeated(l, repeated))
      .map((l) => segmentTracked(l, vocab))
      .join("\n")
      .trim();
    if (text) blocks.push({ sourceKind: "PAGE", sourceIndex: p.n, blockOrder: 0, text, ocrConfidence: null });
  }

  // Pass 3: OCR image-only pages (confidence-flagged like photos).
  for (const n of ocrNeeded) {
    if (n > 0 && ocrNeeded.indexOf(n) >= MAX_OCR_PAGES) {
      unitsFailed.push(n);
      continue;
    }
    try {
      const image = await renderPageAsImage(pdf, n, { canvasImport: () => import("@napi-rs/canvas"), scale: OCR_SCALE });
      const ocr = await ocrBlocks(await prepareForOcr(image), "PAGE", n);
      if (ocr.length) blocks.push(...ocr);
      else unitsFailed.push(n);
    } catch {
      unitsFailed.push(n);
    }
  }

  if (blocks.length === 0) {
    throw new ExtractionError("NO_TEXT", "No readable text was found in this PDF, even after scanning its pages.");
  }
  blocks.sort((a, b) => a.sourceIndex - b.sourceIndex || a.blockOrder - b.blockOrder);
  return { blocks, unitsTotal: pdf.numPages, unitsFailed: unitsFailed.sort((a, b) => a - b) };
}
