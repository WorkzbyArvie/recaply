import { parseDocx } from "./docx.ts";
import { parseImage } from "./image.ts";
import { parsePdf } from "./pdf.ts";
import { parsePptx } from "./pptx.ts";
import { ExtractionError, type AssetKindValue, type ParseResult } from "./types.ts";

const startsWith = (buf: Uint8Array, sig: number[]) => sig.every((b, i) => buf[i] === b);
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const PDF = [0x25, 0x50, 0x44, 0x46]; // %PDF

export async function extract(
  kind: AssetKindValue,
  buf: Uint8Array,
  opts: { photoIndex: number; rotation: number },
): Promise<ParseResult> {
  // Sniff magic bytes: the declared MIME type comes from the client and isn't trusted.
  if ((kind === "PPTX" || kind === "DOCX") && !startsWith(buf, ZIP)) {
    throw new ExtractionError("CORRUPT_FILE", "This file isn't a valid Office document. It may be corrupt or password-protected.");
  }
  if (kind === "PDF" && !startsWith(buf, PDF)) throw new ExtractionError("CORRUPT_FILE", "This file isn't a valid PDF.");
  switch (kind) {
    case "PPTX":
      return parsePptx(buf);
    case "DOCX":
      return parseDocx(buf);
    case "PDF":
      return parsePdf(buf);
    case "IMAGE":
      return parseImage(buf, opts.photoIndex, opts.rotation);
  }
}
