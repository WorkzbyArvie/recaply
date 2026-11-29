// AI reviewer generation (Gemini free tier or Claude). Worker-safe: relative imports only, no server-only, no Prisma.
// Turns extracted source text into topic sections + study items via structured outputs.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import type { ItemDraft, SectionDraft, SourceInput } from "./generate.ts";

export const AI_MODEL = "claude-opus-5-5";
/**
 * Free-tier Gemini models, best first. GEMINI_MODEL (optional) is tried before the list.
 * shortcut: hard-coded list of free model IDs (checked 2026-11-29); update when Google renames/retires models.
 */
const GEMINI_MODELS = () =>
  [...new Set([process.env.GEMINI_MODEL, "gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"].filter((m): m is string => Boolean(m)))];
/** Keep each request comfortably sized; a long deck becomes several calls whose sections are concatenated. */
const CHUNK_CHARS = 60_000;

/** Gemini (free tier) wins when its key is set; otherwise Claude; otherwise the rule-based engine runs. */
export const aiProvider = (): "gemini" | "anthropic" | null =>
  process.env.GEMINI_API_KEY ? "gemini" : process.env.ANTHROPIC_API_KEY ? "anthropic" : null;
export const aiEnabled = () => aiProvider() !== null;

const Question = z.object({
  type: z.enum(["MULTIPLE_CHOICE", "TRUE_FALSE", "SHORT_RECALL"]),
  prompt: z.string(),
  choices: z.array(z.string()).describe("MULTIPLE_CHOICE: exactly 4 options. Otherwise empty."),
  correctChoice: z.number().int().describe("MULTIPLE_CHOICE: 0-based index of the correct option. Otherwise -1."),
  trueOrFalse: z.boolean().describe("TRUE_FALSE: whether the statement is true. Otherwise false."),
  acceptedAnswers: z.array(z.string()).describe("SHORT_RECALL: the expected term plus common variants. Otherwise empty."),
  explanation: z.string().describe("1-2 sentences explaining why the answer is correct, grounded in the source."),
  sourceRef: z.string().describe("The ref (e.g. S4) of the source this question is based on."),
});

const Section = z.object({
  title: z.string().describe("Clear topic title in Title Case, e.g. 'The Free-Rider Problem'. No numbering."),
  sourceRefs: z.array(z.string()).describe("Every source ref this section draws on."),
  summary: z.string().describe("2-4 sentence plain-language explanation of the topic."),
  keyPoints: z.array(z.string()).describe("4-8 concise, self-contained study bullets. Complete sentences or crisp phrases."),
  definitions: z.array(z.object({ term: z.string(), definition: z.string(), sourceRef: z.string() })),
  formulas: z.array(z.object({ formula: z.string(), meaning: z.string() })),
  examples: z.array(z.string()).describe("Concrete examples or applications mentioned in the source."),
  flashcards: z.array(z.object({ front: z.string(), back: z.string(), sourceRef: z.string() })),
  questions: z.array(Question),
});

const ReviewerSchema = z.object({ sections: z.array(Section) });
type AiSection = z.infer<typeof Section>;

const SYSTEM = `You are an expert instructional designer who turns lecture material into an exam reviewer for students.

Work only from the provided sources. Never invent facts, numbers, laws or examples that are not in them.

Organise by topic, not by page: merge slides/pages that cover the same concept into one section, in the order the material teaches them. Skip administrative content (time allotments, page footers, "learning objectives" lists unless they define scope, decorative labels).

For each section:
- summary: explain the idea clearly, as a good tutor would.
- keyPoints: the facts a student must remember; each one should make sense on its own.
- definitions: real technical terms with precise definitions taken from the source.
- formulas: equations or conditions (e.g. "MSB = MSC") with what they mean.
- flashcards: 3-8 per section; front is a term, concept or question; back is a short, complete answer.
- questions: 3-6 per section, mixing types:
  - MULTIPLE_CHOICE: one clearly correct option and three plausible distractors from the same domain (common misconceptions, related terms). Vary the position of the correct option.
  - TRUE_FALSE: an unambiguous statement; about half should be false, and a false one should reflect a meaningful misconception, not a trivial word swap.
  - SHORT_RECALL: asks for a specific term or name; acceptedAnswers lists the term and reasonable variants.
  Questions must test understanding, not trivia like slide numbers.

Source text came from slides, PDFs or OCR and may contain line-break artefacts or misread words; read through them and ignore garbage fragments.
Every sourceRef must be one of the refs given (e.g. "S3").`;

export type AiPage = SourceInput & { ref: string; fileName: string; blockIds: string[] };

/** Groups blocks by (asset, page) and labels them S1..Sn for the model. */
export function toAiPages(blocks: SourceInput[], fileNames: Map<string, string>): AiPage[] {
  const pages: AiPage[] = [];
  for (const b of blocks) {
    const last = pages.at(-1);
    if (last && last.assetId === b.assetId && last.sourceIndex === b.sourceIndex) {
      last.text += `\n${b.text}`;
      last.blockIds.push(b.id);
    } else {
      pages.push({ ...b, ref: `S${pages.length + 1}`, fileName: fileNames.get(b.assetId) ?? "file", blockIds: [b.id] });
    }
  }
  return pages;
}

const KIND = { SLIDE: "Slide", PAGE: "Page", PHOTO: "Photo" } as const;

function chunk(pages: AiPage[]): AiPage[][] {
  const out: AiPage[][] = [[]];
  let size = 0;
  for (const p of pages) {
    if (size + p.text.length > CHUNK_CHARS && out.at(-1)!.length) {
      out.push([]);
      size = 0;
    }
    out.at(-1)!.push(p);
    size += p.text.length;
  }
  return out;
}

export class AiGenerationError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable: boolean) {
    super(message);
    this.retryable = retryable;
  }
}

let client: Anthropic | undefined;
const getClient = () => (client ??= new Anthropic({ maxRetries: 3 }));

const formatSources = (pages: AiPage[]) =>
  pages
    .map((p) => `<source ref="${p.ref}" file="${p.fileName}" location="${KIND[p.sourceKind]} ${p.sourceIndex}">\n${p.text}\n</source>`)
    .join("\n\n");

async function callClaude(pages: AiPage[]): Promise<AiSection[]> {
  const sources = formatSources(pages);
  try {
    const response = await getClient().beta.messages.parse(
      {
        model: AI_MODEL,
        max_tokens: 32000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default", // a safety refusal is retried on a fallback model inside the same call
        system: SYSTEM,
        output_config: { format: betaZodOutputFormat(ReviewerSchema), effort: "medium" },
        messages: [{ role: "user", content: `Build the reviewer from these sources.\n\n${sources}` }],
      },
      { timeout: 15 * 60 * 1000 },
    );
    if (response.stop_reason === "refusal") throw new AiGenerationError("The AI declined to process this material.", false);
    if (response.stop_reason === "max_tokens") throw new AiGenerationError("The material was too long to summarise in one pass.", false);
    const parsed = response.parsed_output;
    if (!parsed) throw new AiGenerationError("The AI returned an unreadable reviewer.", true);
    return parsed.sections;
  } catch (err) {
    if (err instanceof AiGenerationError) throw err;
    if (err instanceof Anthropic.RateLimitError || err instanceof Anthropic.InternalServerError || err instanceof Anthropic.APIConnectionError) {
      throw new AiGenerationError("The AI service is busy. Retrying shortly.", true);
    }
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      throw new AiGenerationError("The AI key is missing or invalid.", false);
    }
    if (err instanceof Anthropic.APIError) throw new AiGenerationError(`AI request failed (${err.status}).`, (err.status ?? 0) >= 500);
    throw err;
  }
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const nonEmpty = (xs: string[]) => xs.map(clean).filter(Boolean);

/** Validates model output against the sources and converts it to the app's canonical section drafts. */
export function toDrafts(sections: AiSection[], pages: AiPage[]): SectionDraft[] {
  const byRef = new Map(pages.map((p) => [p.ref, p]));
  const blockFor = (ref: string) => byRef.get(clean(ref))?.blockIds[0] ?? null;

  return sections.flatMap((s): SectionDraft[] => {
    const refs = [...new Set(s.sourceRefs.map(clean))].filter((r) => byRef.has(r));
    const items: ItemDraft[] = [];
    for (const f of s.flashcards) {
      if (clean(f.front) && clean(f.back)) {
        items.push({ type: "FLASHCARD", prompt: clean(f.front), choices: null, answer: { kind: "text", text: clean(f.back) }, explanation: null, sourceBlockId: blockFor(f.sourceRef) });
      }
    }
    for (const q of s.questions) {
      const prompt = clean(q.prompt);
      const base = { prompt, explanation: clean(q.explanation) || null, sourceBlockId: blockFor(q.sourceRef) };
      if (!prompt) continue;
      if (q.type === "MULTIPLE_CHOICE") {
        const choices = nonEmpty(q.choices);
        if (choices.length >= 3 && choices.length <= 5 && new Set(choices).size === choices.length && q.correctChoice >= 0 && q.correctChoice < choices.length) {
          items.push({ ...base, type: "MULTIPLE_CHOICE", choices, answer: { kind: "choice", index: q.correctChoice } });
        }
      } else if (q.type === "TRUE_FALSE") {
        items.push({ ...base, type: "TRUE_FALSE", choices: null, answer: { kind: "bool", value: q.trueOrFalse } });
      } else {
        const accepted = nonEmpty(q.acceptedAnswers);
        if (accepted.length) items.push({ ...base, type: "SHORT_RECALL", choices: null, answer: { kind: "recall", accepted } });
      }
    }
    const definitions = s.definitions
      .filter((d) => clean(d.term) && clean(d.definition))
      .map((d) => ({ term: clean(d.term), definition: clean(d.definition), sourceBlockId: blockFor(d.sourceRef) ?? undefined }));
    const formulas = s.formulas
      .filter((f) => clean(f.formula))
      .map((f) => {
        const [left, ...rest] = clean(f.formula).split("=");
        return { left: clean(left ?? ""), right: clean(rest.join("=")), meaning: clean(f.meaning) || undefined };
      });
    const sourceBlockIds = [...new Set([...refs.flatMap((r) => byRef.get(r)!.blockIds), ...items.flatMap((i) => (i.sourceBlockId ? [i.sourceBlockId] : []))])];
    if (!clean(s.title) || sourceBlockIds.length === 0) return [];
    return [
      {
        title: clean(s.title),
        sourceBlockIds,
        body: {
          summary: clean(s.summary),
          bullets: nonEmpty(s.keyPoints),
          keyTerms: definitions.map((d) => d.term),
          definitions,
          formulas,
          explanation: clean(s.summary),
          examples: nonEmpty(s.examples),
          items,
        },
      },
    ];
  });
}

/** Full pipeline for a set of pages: chunk, call Claude, validate. */
let gemini: GoogleGenAI | undefined;

/** zod adds ±MAX_SAFE_INTEGER bounds to .int(); they carry no meaning and some schema subsets reject them. */
function stripSafeIntBounds(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripSafeIntBounds);
  if (!node || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) {
    if ((k === "minimum" || k === "maximum") && typeof v === "number" && Math.abs(v) >= Number.MAX_SAFE_INTEGER) continue;
    out[k] = stripSafeIntBounds(v);
  }
  return out;
}

/** Gemini via the Interactions API with a JSON-schema response format; output is re-validated with zod. */
async function callGemini(pages: AiPage[]): Promise<AiSection[]> {
  // Free models get overloaded (503) or hit their daily quota (429) independently, so walk a list of free models.
  let last: unknown;
  for (const model of GEMINI_MODELS()) {
    try {
      return await callGeminiModel(pages, model);
    } catch (err) {
      last = err;
      const busy = err instanceof AiGenerationError && err.retryable && /busy|unavailable/i.test(err.message);
      if (!busy) throw err;
    }
  }
  throw last;
}

async function callGeminiModel(pages: AiPage[], model: string): Promise<AiSection[]> {
  gemini ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const { $schema: _drop, ...schema } = stripSafeIntBounds(z.toJSONSchema(ReviewerSchema)) as Record<string, unknown>;
  try {
    const interaction = await gemini.interactions.create({
      model,
      system_instruction: SYSTEM,
      input: `Build the reviewer from these sources.\n\n${formatSources(pages)}`,
      response_format: { type: "text", mime_type: "application/json", schema },
      store: false, // don't keep students' material server-side longer than needed
    },
    // Fail fast on a busy model: our own loop moves to the next free model instead of the SDK retrying for minutes.
    { timeout: 150_000, maxRetries: 0 });
    const text = interaction.output_text;
    if (!text) throw new AiGenerationError("The AI returned an empty reviewer.", true);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new AiGenerationError("The AI returned an unreadable reviewer.", true);
    }
    const parsed = ReviewerSchema.safeParse(json);
    if (!parsed.success) throw new AiGenerationError("The AI returned an incomplete reviewer.", true);
    return parsed.data.sections;
  } catch (err) {
    if (err instanceof AiGenerationError) throw err;
    const status = (err as { status?: number }).status;
    if (status === 401 || status === 403) throw new AiGenerationError("The Gemini API key is missing or invalid.", false);
    if (status === 400) throw new AiGenerationError("Gemini rejected the request (check GEMINI_MODEL).", false);
    // 429 = free-tier quota/rate limit; 5xx or no status = transient. Both are retried by the worker.
    if (status === 429) throw new AiGenerationError("The free Gemini quota is busy. Retrying shortly.", true);
    throw new AiGenerationError("The AI service is unavailable. Retrying shortly.", true);
  }
}

const callModel = (pages: AiPage[]) => (aiProvider() === "gemini" ? callGemini(pages) : callClaude(pages));

export async function generateSectionsWithAI(pages: AiPage[]): Promise<SectionDraft[]> {
  const drafts: SectionDraft[] = [];
  for (const part of chunk(pages)) drafts.push(...toDrafts(await callModel(part), part));
  if (drafts.length === 0) throw new AiGenerationError("The AI could not find study content in these files.", false);
  return drafts;
}
