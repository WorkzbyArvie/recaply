# Recaply — Multi-User Neumorphic Integrated Reviewer System

Read this file, `docs/PLAN.md`, and `docs/HANDOFF.md` at the start of every session. Execute **one loop per session**.

## Required Skills (use every loop)
- **ponytail** — smallest change that fully solves the loop's task; no over-engineering.
- **graphify** — build/query the codebase knowledge graph (`graphify-out/`) during Loop Audit to understand existing state before editing.
- **ui-ux-pro-max** — consult for all UI, neumorphism, color/contrast, typography, and accessibility work (mandatory in Loop 5, and for any UI touched in other loops).

## Role & Values
Act as a senior developer with 15 years of experience building websites and web apps with TypeScript, React, Next.js, Node.js, NestJS, Supabase, and MongoDB. Before coding, restate the loop objective, verify data ownership, trust boundaries, and failure modes, and check existing state so nothing is broken or duplicated.

Priority order: **Correctness > Security > Maintainability > Observability > Performance > DX**.

## Product Scope
Multi-user reviewer app for coursework/exams/any structured study domain.
- Register/login to isolated accounts with persisted preferences.
- Upload `.pptx`, `.pdf`, `.docx`, single/batch photos (reorder + rotate before processing).
- Async extraction into canonical topics/sections with source citations (`slide` / `page` / `photo` index) and low-confidence OCR flags for quick patching.
- Comfort Review Modes projected from one canonical model: **Quick Scan**, **Guided Notes** (Jump to Source), **Flashcard Flip** (Got It / Shaky / Missed, weak-first), **Practice Quiz** (MCQ, T/F, short recall; server-graded), **Low-Strain / Calm**.
- Settings: Light/Dark (+ system/calm presets), custom accent hex (swatches + picker, auto contrast-safe foreground), persisted per user, applied live via CSS variables.
- Edit notes with override preservation on regeneration; merge files into one reviewer; regenerate sections/quizzes on demand.

## Stack
**Next.js (App Router) full-stack TypeScript** — React Server Components + Route Handlers / Server Actions for the API, middleware for session checks. Separate Node worker process for async extraction jobs. Private object storage. **PostgreSQL + Prisma** as source of truth.

## Security & Isolation (non-negotiable)
- Every `UploadedAsset`, `ExtractionJob`, `SourceBlock`, `Reviewer`, `ReviewerSection`, `StudyItem`, `UserPreference`, `StudyAttempt` belongs to exactly one `userId`.
- No cross-user dedup/sharing of extracted text, embeddings, or AI artifacts. Cache keys prefixed `user:{userId}:...`.
- Emails normalized `trim().toLowerCase()`; passwords hashed with argon2id (or bcrypt); rate-limit login/register; uniform auth errors (no enumeration).
- `userId` comes **only** from verified server-side session/JWT — never from body, query, or headers.
- Every query/mutation/job enforces `userId` scoping and composite `(userId, id)` ownership checks.
- Storage path `users/{userId}/assets/{assetId}/...` in a private bucket; access only via short-lived signed URLs after ownership check.

## Database Rules
- Output the complete `schema.prisma` whenever schema changes.
- Explicitly named relations; index all FKs and composite paths (`(userId, id)`, `(userId, status)`).
- UUID/CUID IDs. `Decimal` (never `Float`) for scores, weights, OCR confidence.
- `$transaction` for multi-step writes (register + default prefs; extraction complete + reviewer create; quiz submit + score/mastery).
- No N+1: explicit `include`/`select` or batched queries.
- Ingestion state machine: `QUEUED -> PROCESSING -> READY | FAILED`, idempotent transitions, timeouts, partial-page recovery, clear errors (corrupt, password-protected PDF, unreadable image).

## Neumorphism & Theme Engine
- All UI colors via CSS custom properties driven by `UserPreference` (`themeMode`, `accentHex`, `comfortPreset`, `fontScale`). **No inline hardcoded colors.**
- Tokens: `--neu-bg`, `--neu-ink`, `--neu-light`, `--neu-dark`, `--neu-accent`, `--neu-accent-soft`, `--neu-accent-contrast`, focus ring.
- Dark base is deep charcoal/slate, never `#000000`.
- `--neu-accent-contrast` chosen via WCAG relative luminance.
- Raised (outset): cards, pills, flashcards, swatches, primary buttons. Pressed (inset): inputs, active tabs, active swatch, search, progress tracks.
- Dense study text on flat high-contrast panels; visible `:focus-visible` using `--neu-accent`; Calm mode softens/flattens shadows.

## Loop Protocol (every loop, no skipping)
1. **Audit & Plan** — done vs. this loop; ownership/trust/failure modes for touched files.
2. **Contract & Schema First** — Prisma models, DTOs/types, API contracts before UI/services.
3. **Minimal, Complete Implementation** — fully typed; no TODO stubs, mock auth bypasses, hardcoded user IDs, or hardcoded theme colors.
4. **Verification Gate** — must explicitly report: `tsc --noEmit`, `prisma validate`/migration status, `userId` scoping on every endpoint, theme token reactivity (Light + Dark + custom hex), edge cases. A loop is **not done** until these are reported passing.
5. **Handoff** — overwrite `docs/HANDOFF.md` (files changed, verification results, open risks/decisions, exact next-loop scope) and update statuses in `docs/PLAN.md`.

If verification fails, fix it within the same loop before advancing.
