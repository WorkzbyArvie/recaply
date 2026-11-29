# Loop Plan

Statuses: `DONE` | `IN PROGRESS` | `PENDING`

| Loop | Scope | Status |
|------|-------|--------|
| 1 | Architecture & `schema.prisma`: `User`, `Session`, `UserPreference` (themeMode, accentHex, comfortPreset, fontScale), `UploadedAsset`, `ExtractionJob`, `SourceBlock`, `Reviewer`, `ReviewerSection`, `StudyItem`, `StudyAttempt` + migration setup, repo scaffold | DONE |
| 2 | Auth & Settings API: register, login, logout, session middleware, rate limiting, `GET/PATCH /settings/preferences` | DONE |
| 3 | Private upload & extraction worker: signed uploads, async parsers/OCR for pptx/pdf/docx/photos, citations, OCR confidence flags | DONE |
| 4 | Canonical reviewer & comfort mode engine: generation, section/OCR edits with override preservation, multi-file merge, server-graded quiz, flashcard mastery | DONE |
| 5 | Neumorphic frontend: auth screens, dashboard, batch photo tray, Study Workspace (5 modes), Settings (live Light/Dark + accent picker) | DONE |
| 6 | Hardening & regression: cross-user IDOR tests, error/retry states, contrast checks across themes + custom colors, observability logging | DONE |

## Model guidance
- Loops 1 and 6: strongest reasoning model (schema/isolation design, security audit).
- Loops 2–5: fast/focused runs are fine.
