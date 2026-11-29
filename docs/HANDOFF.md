# Handoff

_Overwritten at the end of every loop._

## Last completed loop
**Loop 6: End-to-end hardening & regression sweep** (Recaply). **All 6 planned loops are done.**

## Files created/updated
- `prisma/schema.prisma`: new `RateLimit` model (key PK, count, resetAt + index). Migration `prisma/migrations/0002_rate_limit/` generated and applied.
- `lib/auth/rate-limit.ts`: **Postgres-backed** fixed window using one atomic `INSERT … ON CONFLICT DO UPDATE … RETURNING`. Works across instances and restarts. Callers (login, register, uploads) now `await` it.
- `lib/http.ts`: `clientIp` only trusts `x-real-ip` / `x-forwarded-for` when `TRUST_PROXY=true`. Documented in `.env.example` (default `false`). Local `.env` is set to `true` for development.
- `instrumentation.ts`: `onRequestError` writes a structured `server.error` JSON line (method, path without query string, route, digest, message).
- `app/api/uploads/[assetId]/route.ts`: **DELETE**. Deletes the database row first (cascades to blocks, job, citations and linked study items), then removes the storage object. If storage fails, logs `storage.orphan`; the object can't be reached anyway (private bucket, no row to sign a URL from).
- `app/api/reviewers/[reviewerId]/route.ts`: **DELETE** (`deleteMany` filtered by userId; files are kept).
- `app/api/uploads/[assetId]/retry/route.ts`: FAILED → QUEUED with attempts reset. Only FAILED jobs move, so it's safe against races. Returns 409 otherwise.
- `scripts/worker.ts`: hourly cleanup of expired sessions and expired rate-limit rows.
- UI: `FileLibrary` has Retry (failed files) and Delete (with confirmation). `StudyWorkspace` has Delete reviewer. New `app/error.tsx` (safe message plus digest) and `app/not-found.tsx` (doesn't reveal whether the resource exists).
- `scripts/check-idor.ts`: **isolation sweep**.
  - 16 mutating/read routes called anonymously (must get 401) and as another user (must get 404, 409 or 400).
  - 4 list endpoints must return nothing of user A's.
  - A snapshot of A's data must be unchanged afterwards.
  - Also covers owner flows (retry, cascading deletes) and the rate limiter (10 × 401 then 429, row stored in Postgres, other IPs unaffected).
- `scripts/run-http-checks.ts`, and `package.json` scripts:
  - `npm run check` = tsc + prisma validate + all unit checks
  - `npm run check:http -- <baseUrl>` = all 5 HTTP suites
- HTTP check scripts send a random private `x-real-ip` so test runs don't share rate-limit buckets.
- `graphify-out/`: knowledge graph (`graph.html`, `graph.json`, `GRAPH_REPORT.md`). Git-ignored.

## Verification results
- `npm run check`: **passed** (tsc, prisma validate, Loop 2–5 unit and contrast checks)
- `npm run check:http -- http://localhost:3123`: **all 5 suites passed**
  - Loop 2 auth, Loop 3 isolation, Loop 4 reviewer engine, Loop 5 pages
  - `idor: OK (20 routes × anon + other user)`, `owner flows: OK`, `rate limit: OK (stored in Postgres)`
- Server log during the full run: **0 `server.error` lines**. Every action produced its structured event (auth.*, reviewer.*, section.*, quiz.*, flashcard.*, uploads.deleted, job.retry_requested, …). One expected `storage.orphan`, because there are no storage keys.
- `next build`: passed.
- **graphify** (code structure only, 83 files): 505 nodes, 1303 edges, 22 communities.
  - Most-connected nodes: `getAuthUserId()` (56), `jsonError()` (45), `log()` (39), `isUuid()` (38).
  - **Trust-boundary check from the graph: 17 of 20 API route files call `getAuthUserId()`. The other 3 are login, register and logout, which run before a session exists, as intended.** Every signed-in page/layout also calls it.
  - Graph health warnings (from the extraction, not app bugs): 1 dangling edge, 4 self-loops, 13 collapsed duplicate edges.
  - The 3 markdown docs were not included (code-only graph).
- **Not verified:**
  - Browser visual and axe accessibility pass (no browser automation here; contrast is enforced in code instead)
  - Real storage upload and worker run (needs `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`)
  - Password-protected PDF test file

## Open risks / decisions
1. **Add Supabase Storage keys** to `.env`, then run `npm run worker` and do one real upload of each type.
2. Set `TRUST_PROXY=true` in production only behind Vercel or a reverse proxy that overwrites forwarding headers.
3. Sessions have a fixed 30-day lifetime with no renewal on activity. Expired sessions are rejected and cleaned up hourly.
4. Deleting a file that a reviewer uses removes its study items and citations. The sections keep their text, but "Jump to Source" for them disappears.
5. Generation is rule-based. The LLM upgrade path is `lib/reviewer/generate.ts`.
6. tesseract downloads its language data on first run. Bundle it for offline deploys.
7. **Nothing is committed to git yet.** Recommend committing per loop or as a single initial commit.

## Next steps (beyond the 6-loop plan)
- Deployment loop: Vercel for the app, plus a worker host (e.g. Fly/Railway). Set env vars and run `prisma migrate deploy`.
- Optional: LLM-backed generation; OCR for scanned PDFs; session renewal on activity; Playwright and axe e2e in CI.


---

## Post-loop work (2026-11-29): reviewer quality, AI generation, PDF export

**Why:** user testing showed the reviewer generator produced broken output: letter-spaced headings ("AMODULEINPUBLICFINANCE"), two-column slides interleaved, per-line bullets, repeated footers, fragment flashcards ("A good that") and nonsense true/false items.

### Extraction (lib/extraction/layout.ts, pdf.ts)
- **Layout-aware PDF text.** Lines are rebuilt from fragment coordinates.
- **Reading order.** Recursive XY-cut, so columns and boxes read in order.
- **Tracked headings.** Letter-spaced headings are collapsed, then re-split using the document's own vocabulary plus common words (DP segmentation).
- **Paragraphs.** Wrapped lines merge into paragraphs, and lone list-number badges attach to their items.
- **Repeated text.** Running headers and footers that appear on most pages are dropped.
- **Image-only pages.** PDF pages with no text layer are OCR'd (see earlier OCR fallback).

### Generation
- **AI path (lib/reviewer/ai.ts).** Used when `ANTHROPIC_API_KEY` is set.
  - Model and output: Claude Opus 5.5, structured output (zod via `betaZodOutputFormat`), `fallbacks: "default"` (server-side refusal fallback), effort medium.
  - Organisation: groups content by topic and writes a summary, key points, definitions, formulas with meanings, examples, 3–8 flashcards and 3–6 mixed questions (MCQ with plausible distractors, true/false misconceptions, short recall) per topic, each with an explanation and a source ref.
  - Validation: model output is checked against the sources. Invalid MCQs and unknown refs are dropped.
  - Large inputs: chunked at 60k characters per call.
- **Background build (lib/reviewer/job.ts, run by scripts/worker.ts).**
  - New `Reviewer.status` GENERATING/READY/FAILED, plus `generationError`, `genAttempts` and `lockedUntil` (migration 0004).
  - Leased claim; at most 3 retryable attempts.
  - On final failure, falls back to the rule-based engine with a user-visible note.
  - Merges only generate the files not yet covered.
- **Rule fallback (generate.ts), much stricter.**
  - Course labels ("2 · PUBLIC GOODS", "MODULE OVERVIEW") are stripped from titles; slide titles are title-cased.
  - A definition needs a capitalised term of 5 words or fewer and an explanation of 4+ words, with no clause openers, dangling ends, or learning-objective/admin terms.
  - Lines under 3 words are dropped from bullets.
- **Shared persistence (lib/reviewer/build.ts).** `publicBody()` strips AI answer keys (`body.items`) from everything sent to the browser.
- **Section regeneration.** Uses the AI when it's configured; `maxDuration` is 120.

### UI
- **Workspace build status.**
  - While building: live "Building your reviewer…" state that auto-refreshes.
  - FAILED: shows a Try again button (POST /api/reviewers/[id]/retry).
  - A note appears when the rule fallback was used.
- **Topic content.** Quick Scan shows topic summaries; formulas show their meaning.
- **Dashboard.** Reviewer cards show Building… / Build failed badges.
- **Saved.** The workspace header shows "Saved to your library" (everything is persisted automatically).
- **Export PDF.** `/reviewers/[id]/print` (owner-only; 404 for other users) is a print-ready document: cover, contents, topics, sources, flashcards table, practice questions and answer key. The Export PDF button opens it and starts the browser's Save as PDF dialog. Prints always use the light palette (`@media print` in themeCss).

### Bug found and fixed during verification
- An infinite loop in title extraction (`topic ??= lines.shift()`) froze the server on consecutive course labels. Fixed, with a regression test in check-loop4.

### Verification
- tsc passes; `npm run check` (now including scripts/check-ai.ts) passes; `npm run check:http` passes all 5 suites (IDOR sweep now 21 routes; export page isolation added).
- **Real browser end-to-end** (Edge, playwright-core, scratchpad): register, upload the real Lesson 3 PDF through signed storage, worker extraction, create reviewer, all modes, export page. Passed, with no page errors.
- **Lesson 3 fallback output:** 26 topics titled like "The Coase Theorem", "Moral hazard", "Government failure"; 37 definitions.
- **Not verified:** the live Claude call. No `ANTHROPIC_API_KEY` is configured; the mapping and validation are unit-tested offline.

### Open
- Add `ANTHROPIC_API_KEY` to .env, restart the worker, then create a reviewer to see AI notes. Each reviewer costs roughly a few cents to a few tens of cents depending on length (Opus 5.5 at $4/$20 per MTok).
- Existing reviewers built before this change keep their old (poor) content. Create new ones, or use Regenerate per section.
- The print export relies on the browser's Save as PDF (no server-side PDF engine).
