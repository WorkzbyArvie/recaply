// Loop 3 self-check: parsers on generated fixtures + upload validation.
// Usage: node scripts/check-loop3.ts
import assert from "node:assert/strict";
import { strToU8, zipSync } from "fflate";
import sharp from "sharp";
import { extract } from "../lib/extraction/index.ts";
import { terminateOcr } from "../lib/extraction/image.ts";
import { ExtractionError } from "../lib/extraction/types.ts";
import { parseBatchArrangement, parseUploadRequest, safeFileName } from "../lib/uploads.ts";

const opts = { photoIndex: 1, rotation: 0 };
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    return e instanceof ExtractionError ? e.code : `UNEXPECTED:${String(e)}`;
  }
};

// --- validation
assert.equal(safeFileName("../../etc/passwd"), "passwd");
assert.equal(safeFileName("Lecture 1 – Cells.pptx"), "Lecture_1_Cells.pptx");
assert.equal(parseUploadRequest({ files: [{ name: "a.exe", sizeBytes: 10 }] }).ok, false);
assert.equal(parseUploadRequest({ files: [{ name: "a.pdf", sizeBytes: 26 * 1024 * 1024 }] }).ok, false);
assert.equal(parseUploadRequest({ files: [{ name: "a.pdf", sizeBytes: 10 }], batch: true }).ok, false, "batch is photos only");
const okReq = parseUploadRequest({ files: [{ name: "Notes.PDF", sizeBytes: 10 }] });
assert.ok(okReq.ok && okReq.value.files[0]?.kind === "PDF" && okReq.value.files[0].mimeType === "application/pdf");
const id = "3f2b8f2e-1c1a-4d4e-9a7b-0c6c2b1e9f10";
assert.equal(parseBatchArrangement({ items: [{ assetId: id, rotation: 45 }] }).ok, false);
assert.equal(parseBatchArrangement({ items: [{ assetId: id, rotation: 90 }, { assetId: id, rotation: 0 }] }).ok, false);
assert.equal(parseBatchArrangement({ items: [{ assetId: id, rotation: 270 }] }).ok, true);
console.log("validation: OK");

// --- PPTX
const slide = (t: string) => strToU8(`<p:sld><a:p><a:r><a:t>${t}</a:t></a:r></a:p><a:p><a:r><a:t>Second &amp; line</a:t></a:r></a:p></p:sld>`);
const pptx = zipSync({ "ppt/slides/slide2.xml": slide("Mitosis"), "ppt/slides/slide1.xml": slide("Cell Theory"), "ppt/slides/slide10.xml": strToU8("<p:sld/>") });
const p = await extract("PPTX", pptx, opts);
assert.deepEqual(p.blocks.map((b) => [b.sourceIndex, b.text]), [[1, "Cell Theory\nSecond & line"], [2, "Mitosis\nSecond & line"]]);
assert.deepEqual(p.unitsFailed, [3], "empty slide reported, not fatal");
assert.equal(await code(extract("PPTX", strToU8("not a zip"), opts)), "CORRUPT_FILE");
console.log("pptx: OK");

// --- DOCX
const docx = zipSync({
  "[Content_Types].xml": strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
  "_rels/.rels": strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
  "word/document.xml": strToU8('<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Photosynthesis</w:t></w:r></w:p><w:p><w:r><w:t>Light reactions occur in the thylakoid.</w:t></w:r></w:p></w:body></w:document>'),
});
const d = await extract("DOCX", docx, opts);
assert.deepEqual(d.blocks.map((b) => [b.sourceKind, b.sourceIndex, b.blockOrder, b.text]), [
  ["PAGE", 1, 0, "Photosynthesis"],
  ["PAGE", 1, 1, "Light reactions occur in the thylakoid."],
]);
assert.equal(await code(extract("DOCX", strToU8("PK\u0003\u0004garbage"), opts)), "CORRUPT_FILE");
console.log("docx: OK");

// --- PDF (hand-built, 2 pages: one with text, one blank)
function buildPdf(pages: string[]) {
  const objs: string[] = [];
  const pageIds = pages.map((_, i) => 3 + i * 2);
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[2] = `<< /Type /Pages /Kids [${pageIds.map((n) => `${n} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  const fontId = 3 + pages.length * 2;
  pages.forEach((text, i) => {
    const stream = text ? `BT /F1 18 Tf 72 720 Td (${text}) Tj ET` : "";
    objs[pageIds[i]!] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${pageIds[i]! + 1} 0 R >>`;
    objs[pageIds[i]! + 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  objs[fontId] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let n = 1; n < objs.length; n++) {
    offsets[n] = out.length;
    out += `${n} 0 obj\n${objs[n]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return strToU8(out);
}
const pdf = await extract("PDF", buildPdf(["Krebs cycle yields NADH", ""]), opts);
assert.equal(pdf.blocks.length, 1);
assert.equal(pdf.blocks[0]?.sourceIndex, 1);
assert.match(pdf.blocks[0]!.text, /Krebs cycle yields NADH/);
assert.deepEqual(pdf.unitsFailed, [2], "blank page skipped (partial-page recovery)");
assert.equal(await code(extract("PDF", buildPdf([""]), opts)), "NO_TEXT");
assert.equal(await code(extract("PDF", strToU8("%PDF-1.4 broken"), opts)), "CORRUPT_FILE");
assert.equal(await code(extract("PDF", strToU8("hello"), opts)), "CORRUPT_FILE");
console.log("pdf: OK");

// --- IMAGE (OCR) — rendered sideways, then corrected with rotation=90
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="220"><rect width="100%" height="100%" fill="white"/><text x="30" y="130" font-family="Arial" font-size="64" fill="black">Mitochondria ATP</text></svg>`;
const sideways = await sharp(Buffer.from(svg)).rotate(270).png().toBuffer();
const img = await extract("IMAGE", sideways, { photoIndex: 4, rotation: 90 });
assert.equal(img.blocks[0]?.sourceKind, "PHOTO");
assert.equal(img.blocks[0]?.sourceIndex, 4);
assert.match(img.blocks.map((b) => b.text).join(" "), /Mitochondria/i);
const conf = img.blocks[0]!.ocrConfidence!;
assert.ok(conf > 0 && conf <= 1, `confidence normalized to 0–1 (got ${conf})`);
const blank = await sharp({ create: { width: 400, height: 300, channels: 3, background: "#ffffff" } }).png().toBuffer();
assert.equal(await code(extract("IMAGE", blank, opts)), "UNREADABLE_IMAGE");
assert.equal(await code(extract("IMAGE", strToU8("not an image"), opts)), "UNREADABLE_IMAGE");
console.log(`image: OK (confidence ${conf})`);

await terminateOcr();
