import mammoth from "mammoth";
import { ExtractionError, type ParseResult } from "./types.ts";

// shortcut: .docx stores no pagination, so "page" ≈ every 3000 characters; render via LibreOffice if exact pages are needed.
const CHARS_PER_PAGE = 3000;

export async function parseDocx(buf: Uint8Array): Promise<ParseResult> {
  let raw: string;
  try {
    raw = (await mammoth.extractRawText({ buffer: Buffer.from(buf) })).value;
  } catch {
    throw new ExtractionError("CORRUPT_FILE", "This document can't be opened. It may be corrupt or password-protected.");
  }
  const paras = raw.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (paras.length === 0) throw new ExtractionError("NO_TEXT", "This document has no readable text.");

  const blocks: ParseResult["blocks"] = [];
  const orderInPage = new Map<number, number>();
  let offset = 0;
  for (const text of paras) {
    const page = Math.floor(offset / CHARS_PER_PAGE) + 1;
    const order = orderInPage.get(page) ?? 0;
    orderInPage.set(page, order + 1);
    blocks.push({ sourceKind: "PAGE", sourceIndex: page, blockOrder: order, text, ocrConfidence: null });
    offset += text.length;
  }
  return { blocks, unitsTotal: orderInPage.size, unitsFailed: [] };
}
