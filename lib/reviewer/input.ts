// Request-body validation for reviewer/study endpoints.
import { isUuid } from "../uploads.ts";

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export function parseIdList(v: unknown, field: string, max: number): Result<string[]> {
  if (!Array.isArray(v) || v.length === 0 || v.length > max) return { ok: false, error: `${field} must list 1–${max} ids.` };
  if (!v.every(isUuid) || new Set(v).size !== v.length) return { ok: false, error: `${field} must be unique ids.` };
  return { ok: true, value: v };
}

export function parseTitle(v: unknown): Result<string> {
  if (typeof v !== "string" || !v.trim() || v.trim().length > 200) return { ok: false, error: "Title must be 1–200 characters." };
  return { ok: true, value: v.trim() };
}

export function parseSubject(v: unknown): Result<string | null> {
  if (v === undefined || v === null || v === "") return { ok: true, value: null };
  if (typeof v !== "string" || v.trim().length > 100) return { ok: false, error: "Subject must be at most 100 characters." };
  return { ok: true, value: v.trim() };
}

export function parseLimit(raw: string | null, fallback: number, max: number) {
  const n = Number(raw ?? fallback);
  return Number.isInteger(n) && n > 0 ? Math.min(n, max) : fallback;
}

export type QuizAnswer = { studyItemId: string; response: unknown };

export function parseQuizSubmission(body: unknown): Result<QuizAnswer[]> {
  const answers = (body as { answers?: unknown } | null)?.answers;
  if (!Array.isArray(answers) || answers.length === 0 || answers.length > 50) return { ok: false, error: "answers must list 1–50 items." };
  const ids = answers.map((a) => (a as { studyItemId?: unknown } | null)?.studyItemId);
  const idCheck = parseIdList(ids, "studyItemId", 50);
  if (!idCheck.ok) return idCheck;
  return { ok: true, value: answers.map((a, i) => ({ studyItemId: idCheck.value[i]!, response: (a as { response?: unknown }).response })) };
}
