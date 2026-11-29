// Dependency-free validation for upload + batch endpoints (also exercised by scripts/check-loop3.ts).
import type { AssetKindValue } from "./extraction/types.ts";

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export const MAX_FILES_PER_REQUEST = 20;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const ROTATIONS = [0, 90, 180, 270] as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const KIND_BY_EXT: Record<string, { kind: AssetKindValue; mime: string }> = {
  pdf: { kind: "PDF", mime: "application/pdf" },
  pptx: { kind: "PPTX", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation" },
  docx: { kind: "DOCX", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  jpg: { kind: "IMAGE", mime: "image/jpeg" },
  jpeg: { kind: "IMAGE", mime: "image/jpeg" },
  png: { kind: "IMAGE", mime: "image/png" },
  webp: { kind: "IMAGE", mime: "image/webp" },
  heic: { kind: "IMAGE", mime: "image/heic" },
};

export const isUuid = (s: unknown): s is string => typeof s === "string" && UUID_RE.test(s);

/** Storage-safe name that keeps the extension; never trusted for paths beyond the asset folder. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  const cleaned = base.normalize("NFKD").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "").slice(-120);
  return cleaned || "file";
}

export type UploadFileSpec = { originalName: string; fileName: string; kind: AssetKindValue; mimeType: string; sizeBytes: number };
export type UploadRequest = { files: UploadFileSpec[]; batch: boolean };

export function parseUploadRequest(body: unknown): Result<UploadRequest> {
  if (typeof body !== "object" || body === null) return { ok: false, error: "Invalid request body." };
  const { files, batch } = body as Record<string, unknown>;
  if (!Array.isArray(files) || files.length === 0) return { ok: false, error: "Add at least one file." };
  if (files.length > MAX_FILES_PER_REQUEST) return { ok: false, error: `Upload at most ${MAX_FILES_PER_REQUEST} files at a time.` };
  if (batch !== undefined && typeof batch !== "boolean") return { ok: false, error: "batch must be a boolean." };

  const out: UploadFileSpec[] = [];
  for (const f of files) {
    const { name, sizeBytes } = (f ?? {}) as Record<string, unknown>;
    if (typeof name !== "string" || name.length === 0 || name.length > 255) return { ok: false, error: "Each file needs a name." };
    const ext = name.split(".").pop()?.toLowerCase() ?? "";
    const type = KIND_BY_EXT[ext];
    if (!type) return { ok: false, error: `${name}: only .pptx, .pdf, .docx and photos (jpg, png, webp, heic) are supported.` };
    if (typeof sizeBytes !== "number" || !Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_FILE_BYTES) {
      return { ok: false, error: `${name}: files must be between 1 byte and 25 MB.` };
    }
    out.push({ originalName: name, fileName: safeFileName(name), kind: type.kind, mimeType: type.mime, sizeBytes });
  }
  const isBatch = batch ?? false;
  if (isBatch && out.some((f) => f.kind !== "IMAGE")) return { ok: false, error: "A photo batch can only contain photos." };
  return { ok: true, value: { files: out, batch: isBatch } };
}

export type BatchArrangement = { assetId: string; rotation: (typeof ROTATIONS)[number] }[];

/** Body: { items: [{ assetId, rotation }] } — array order is the new photo order. */
export function parseBatchArrangement(body: unknown): Result<BatchArrangement> {
  const items = (body as { items?: unknown } | null)?.items;
  if (!Array.isArray(items) || items.length === 0) return { ok: false, error: "items must be a non-empty array." };
  const seen = new Set<string>();
  const out: BatchArrangement = [];
  for (const it of items) {
    const { assetId, rotation } = (it ?? {}) as Record<string, unknown>;
    if (!isUuid(assetId) || seen.has(assetId)) return { ok: false, error: "Each item needs a unique assetId." };
    if (!ROTATIONS.includes(rotation as (typeof ROTATIONS)[number])) return { ok: false, error: "rotation must be 0, 90, 180 or 270." };
    seen.add(assetId);
    out.push({ assetId, rotation: rotation as (typeof ROTATIONS)[number] });
  }
  return { ok: true, value: out };
}
