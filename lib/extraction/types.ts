// Shared by the Next.js API and the standalone worker: relative .ts imports only, no server-only.

export type SourceKindValue = "SLIDE" | "PAGE" | "PHOTO";
export type AssetKindValue = "PPTX" | "PDF" | "DOCX" | "IMAGE";

export type ExtractedBlock = {
  sourceKind: SourceKindValue;
  sourceIndex: number; // 1-based slide / page / photo number
  blockOrder: number;
  text: string;
  ocrConfidence: number | null; // 0–1; null for native text
};

export type ParseResult = { blocks: ExtractedBlock[]; unitsTotal: number; unitsFailed: number[] };

export type ExtractionErrorCode =
  | "CORRUPT_FILE"
  | "PASSWORD_PROTECTED"
  | "UNREADABLE_IMAGE"
  | "NO_TEXT"
  | "UNSUPPORTED"
  | "TIMEOUT"
  | "STORAGE";

export class ExtractionError extends Error {
  readonly code: ExtractionErrorCode;
  readonly retryable: boolean;
  constructor(code: ExtractionErrorCode, message: string, retryable = false) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
}

export const LOW_CONFIDENCE_THRESHOLD = 0.75;
