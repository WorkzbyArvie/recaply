import sharp from "sharp";
import { createWorker, type Worker } from "tesseract.js";
import { ExtractionError, type ParseResult, type SourceKindValue } from "./types.ts";

let ocr: Promise<Worker> | undefined;
const getOcr = () => (ocr ??= createWorker("eng"));

export async function terminateOcr() {
  if (ocr) await (await ocr).terminate();
  ocr = undefined;
}

/** OCR an already-decoded image into paragraph blocks with 0–1 confidence. Shared by photos and image-only PDF pages. */
export async function ocrBlocks(png: Buffer, sourceKind: SourceKindValue, sourceIndex: number): Promise<ParseResult["blocks"]> {
  const { data } = await (await getOcr()).recognize(png, {}, { blocks: true });
  return (data.blocks ?? [])
    .flatMap((b) => b.paragraphs)
    .map((p) => {
      // Drop lines that are OCR noise from pictures/icons; paragraph confidence = mean of the lines kept.
      const lines = p.lines
        .map((l) => ({ text: l.words.filter(keepWord).map((w) => w.text).join(" ").trim(), conf: l.confidence / 100 }))
        .filter((l) => isWordy(l.text, l.conf));
      const conf = lines.length ? lines.reduce((s, l) => s + l.conf, 0) / lines.length : 0;
      return { text: lines.map((l) => l.text).join("\n"), conf };
    })
    .filter((p) => p.text.length > 0)
    .map((p, i) => ({ sourceKind, sourceIndex, blockOrder: i, text: p.text, ocrConfidence: Math.round(p.conf * 10000) / 10000 }));
}

/** Word-level noise filter: confident words stay; shaky ones stay only if they look like real words or numbers. */
function keepWord(w: { text: string; confidence: number }): boolean {
  if (w.confidence >= 70) return true;
  return w.confidence >= 35 && /^[("'“]?([A-Za-zÀ-ÿ'’-]{3,}|[0-9][0-9.,%₱]*)[.,:;!?)"'”]*$/.test(w.text);
}

/**
 * Heuristic noise filter: real text is mostly letters, has at least one 3+ letter word,
 * and isn't recognised with very low confidence. Artwork tends to yield short symbol soup.
 */
export function isWordy(text: string, conf: number): boolean {
  const chars = text.replace(/\s/g, "");
  if (chars.length < 2 || conf < 0.4) return false;
  const letters = (chars.match(/[A-Za-zÀ-ÿ0-9₱%]/g) ?? []).length;
  const words = text.split(/\s+/).filter((w) => /^[A-Za-zÀ-ÿ'’-]{3,}[.,:;!?)]*$/.test(w));
  return letters / chars.length >= 0.7 && words.length >= 1 && (conf >= 0.6 || words.length >= 2);
}

/** Grayscale + contrast normalisation: measurably better OCR on photos and slide renders. */
export const prepareForOcr = (input: Uint8Array, rotation = 0) =>
  sharp(input).rotate().rotate(rotation).grayscale().normalize().png().toBuffer(); // .rotate() alone applies EXIF orientation

/** photoIndex is the 1-based position in the user's batch; rotation is the user's extra turn (0/90/180/270). */
export async function parseImage(buf: Uint8Array, photoIndex: number, rotation: number): Promise<ParseResult> {
  let png: Buffer;
  try {
    png = await prepareForOcr(buf, rotation);
  } catch {
    throw new ExtractionError("UNREADABLE_IMAGE", "This image can't be read. Try a JPG or PNG photo.");
  }
  const blocks = await ocrBlocks(png, "PHOTO", photoIndex);
  if (blocks.length === 0) {
    throw new ExtractionError("UNREADABLE_IMAGE", "No text could be read from this photo. Retake it with better light and focus.");
  }
  return { blocks, unitsTotal: 1, unitsFailed: [] };
}
