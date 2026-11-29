# Recaply

Turn your slides, PDFs, Word documents and photos of notes into a study reviewer: topic notes, flashcards and practice quizzes, each linked back to the slide, page or photo it came from.

Recaply is a multi-user web app. Every account's files, notes and progress are private to that account.

## Features

- **Upload anything you study from**: `.pptx`, `.pdf`, `.docx`, and photos (JPG, PNG, WebP, HEIC). Photos can be reordered and rotated in a tray before processing.
- **Accurate text extraction**:
  - Layout-aware PDF reading: handles two-column slides, letter-spaced headings, wrapped lines, and repeated headers and footers.
  - OCR for photos and image-only PDFs, with low-confidence text flagged so you can fix misread words.
- **AI-written reviewers**:
  - The material is organised into topics.
  - Each topic gets a summary, key points, definitions, formulas, flashcards and practice questions with explanations.
  - Uses **Google Gemini (free tier)** or **Claude**, and falls back to a built-in rule-based engine when no AI key is set or the AI is unavailable.
- **Five study modes from one reviewer**: Quick Scan, Guided Notes (with "Jump to Source"), Flashcards (Got it / Shaky / Missed, weakest first), Practice Quiz (graded on the server), and Low-Strain mode for late-night study.
- **Your edits are kept**: regenerating a section never overwrites your own notes, and mastery is preserved.
- **Merge files** into one reviewer, and **export to PDF** (cover, contents, notes, flashcards, questions and answer key).
- **Soft UI themes**: light and dark mode, a custom accent colour with automatic contrast checking, adjustable text size, and reduced-motion support.

## Tech stack

| Layer | Choice |
|---|---|
| App | Next.js 15 (App Router), React 19, TypeScript |
| Database | PostgreSQL + Prisma 6 |
| File storage | Supabase Storage (private bucket, signed URLs) |
| Background jobs | Node worker process with a Postgres-backed queue |
| Parsing / OCR | unpdf, mammoth, fflate, tesseract.js, sharp |
| AI | `@google/genai` (Gemini) or `@anthropic-ai/sdk` (Claude), both optional |

## Getting started

### Requirements

- Node.js 22+
- A PostgreSQL database (a free [Supabase](https://supabase.com) project works and also provides the file storage)

### 1. Install

```bash
git clone https://github.com/WorkzbyArvie/recaply.git
cd recaply
npm install
```

### 2. Configure

Copy the example settings and fill them in:

```bash
cp .env.example .env
```

| Variable | Required | What it is |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL connection string (Supabase: Project Settings → Database). |
| `SUPABASE_URL` | Yes | Your project URL, e.g. `https://xxxx.supabase.co`. |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Project Settings → API Keys → service role / secret key. Server-only; never expose it. |
| `STORAGE_BUCKET` | No | Private bucket name (default `recaply-private`, created automatically). |
| `GEMINI_API_KEY` | No | Free key from [Google AI Studio](https://aistudio.google.com/apikey). Enables AI reviewers. |
| `ANTHROPIC_API_KEY` | No | Claude key (paid). Used only if no Gemini key is set. |
| `TRUST_PROXY` | No | Set `true` only behind a proxy that sets the client IP (e.g. Vercel); used for rate limiting. Use `true` for local development. |

With no AI key, reviewers are still created using the rule-based engine.

### 3. Set up the database

```bash
npm run db:deploy
```

### 4. Run

Run the web app and the background worker in two terminals:

```bash
npm run dev      # web app on http://localhost:3000
npm run worker   # reads uploads and builds reviewers
```

## How it works

1. **Upload.** The browser uploads files directly to a private storage bucket using one-time signed URLs.
2. **Extract.** The worker reads each file into text blocks, keeping the slide/page/photo number of every block, and OCRs anything that is an image.
3. **Build.** When you create a reviewer, the worker turns the text into topic sections and study items (with AI if configured), then saves everything in one transaction.
4. **Study.** Each mode is a view of the same reviewer. Quiz answers stay on the server until you submit, and your results update a per-item mastery score that puts weak items first.

## Security and privacy

- Every record belongs to exactly one user. The user is taken only from the server-side session, and ownership is enforced in the database itself with composite foreign keys.
- Passwords are hashed with argon2id. Login and sign-up are rate-limited and return identical errors, so nobody can probe which emails have accounts.
- Uploaded files live in a private bucket and are only reachable through short-lived signed links after an ownership check.
- **Note:** on Gemini's free tier, Google may use submitted content to improve its products. Avoid uploading private documents when using the free tier.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Start the web app in development mode |
| `npm run worker` | Start the extraction and reviewer worker |
| `npm run build` / `npm start` | Production build and server |
| `npm run db:deploy` | Apply database migrations |
| `npm run check` | Typecheck, schema check and all unit tests |
| `npm run check:http -- http://localhost:3000` | Live API tests against a running server, including the cross-user access sweep |

## Project structure

```
app/            Pages (landing, auth, dashboard, study workspace, settings, export) and API routes
components/     UI components (uploader, study modes, settings, landing)
lib/            Auth, storage, extraction (parsers, OCR, layout), reviewer engine (AI + rules), theme
prisma/         Database schema and migrations
scripts/        Background worker and test suites
docs/           Build plan and engineering handoff notes
```
