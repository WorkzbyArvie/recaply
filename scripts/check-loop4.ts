// Loop 4 self-check. Unit: node scripts/check-loop4.ts
// HTTP (seeds READY assets directly, no storage needed): node --env-file=.env scripts/check-loop4.ts http://localhost:3123
import assert from "node:assert/strict";
import { draftItems, draftSections, parseSectionBody } from "../lib/reviewer/generate.ts";
import { grade, nextMastery } from "../lib/reviewer/grade.ts";

// ---------- unit: generator
const sections = draftSections([
  { id: "b1", assetId: "a1", sourceKind: "SLIDE", sourceIndex: 1, text: "Cell Biology\n• Mitochondria: Powerhouse of the cell\nRibosome is the site of protein synthesis\nIt is very small\nE.g. muscle cells have many mitochondria" },
  { id: "b2", assetId: "a1", sourceKind: "SLIDE", sourceIndex: 2, text: "Physics\nF = m a\nVelocity - Rate of change of displacement\nNucleus: Control center of the cell" },
  { id: "b3", assetId: "a1", sourceKind: "SLIDE", sourceIndex: 3, text: "Just one line with no structure" },
]);
assert.equal(sections.length, 3);
assert.equal(sections[0]!.title, "Cell Biology");
assert.deepEqual(sections[0]!.body.keyTerms, ["Mitochondria", "Ribosome"], "pronoun-led 'It is…' is not a definition");
assert.deepEqual(sections[0]!.body.examples, ["E.g. muscle cells have many mitochondria"]);
assert.deepEqual(sections[1]!.body.formulas.map((f) => [f.left, f.right]), [["F", "m a"]]);
assert.equal(sections[2]!.title, "Slide 3", "single unstructured line falls back to source label");
assert.deepEqual(sections[0]!.sourceBlockIds, ["b1"]);

const pool = sections.flatMap((s) => s.body.definitions);
const items = draftItems(sections[0]!.body, pool);
const mcq = items.find((i) => i.type === "MULTIPLE_CHOICE" && i.prompt.includes("Mitochondria"))!;
assert.equal(mcq.choices!.length, 4);
assert.equal(mcq.choices![(mcq.answer as { index: number }).index], "Powerhouse of the cell");
assert.equal(new Set(mcq.choices).size, 4, "no duplicate choices");
assert.deepEqual(draftItems(sections[0]!.body, pool), items, "deterministic");
const tf = items.find((i) => i.type === "TRUE_FALSE")!;
assert.equal(typeof (tf.answer as { value: boolean }).value, "boolean");
assert.ok(draftItems(sections[1]!.body, pool).some((i) => i.type === "FLASHCARD" && i.prompt === "F = ?"));
assert.ok(items.every((i) => i.sourceBlockId === "b1"), "items cite their source block");

assert.equal(parseSectionBody({ bullets: [] }), null);
assert.ok(parseSectionBody({ bullets: ["x"], keyTerms: [], definitions: [{ term: "a", definition: "b" }], formulas: [], explanation: "", examples: [] }));
assert.equal(parseSectionBody({ bullets: [1], keyTerms: [], definitions: [], formulas: [], explanation: "", examples: [] }), null);

// ---------- unit: grading + mastery
assert.deepEqual(grade("MULTIPLE_CHOICE", { kind: "choice", index: 2 }, { index: 2 }), { isCorrect: true });
assert.deepEqual(grade("MULTIPLE_CHOICE", { kind: "choice", index: 2 }, { index: 1 }), { isCorrect: false });
assert.equal(grade("MULTIPLE_CHOICE", { kind: "choice", index: 2 }, { index: "2" }), null, "wrong shape rejected");
assert.deepEqual(grade("TRUE_FALSE", { kind: "bool", value: false }, { value: false }), { isCorrect: true });
assert.deepEqual(grade("SHORT_RECALL", { kind: "recall", accepted: ["Mitochondria"] }, { text: "  the mitochondira " }), { isCorrect: true }, "typo tolerated");
assert.deepEqual(grade("SHORT_RECALL", { kind: "recall", accepted: ["Mitochondria"] }, { text: "ribosome" }), { isCorrect: false });
assert.deepEqual(grade("SHORT_RECALL", { kind: "recall", accepted: ["DNA"] }, { text: "RNA" }), { isCorrect: false }, "short answers must be exact");
assert.equal(grade("FLASHCARD", { kind: "text", text: "x" }, {}), null, "flashcards aren't quiz-graded");
assert.deepEqual(nextMastery(0, 1), { mastery: 0.3, weight: 2.4 });
assert.deepEqual(nextMastery(0.3, 0), { mastery: 0.21, weight: 2.58 });
console.log("unit: OK");

// ---------- HTTP
const base = process.argv[2];
if (base) {
  const { default: prismaPkg } = await import("@prisma/client");
  const db = new prismaPkg.PrismaClient();
  const call = async (path: string, init: RequestInit & { cookie?: string } = {}) => {
    const res = await fetch(base + path, {
      ...init,
      headers: { "content-type": "application/json", origin: base, "x-real-ip": `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`, ...(init.cookie ? { cookie: init.cookie } : {}) },
    });
    return { status: res.status, body: await res.json().catch(() => null), cookie: res.headers.get("set-cookie")?.split(";")[0] };
  };
  const post = (path: string, cookie: string, body: unknown = {}) => call(path, { method: "POST", cookie, body: JSON.stringify(body) });
  const patch = (path: string, cookie: string, body: unknown) => call(path, { method: "PATCH", cookie, body: JSON.stringify(body) });
  const tag = Date.now();
  const register = async (who: string) => {
    const email = `check-${who}-${tag}@example.test`;
    const r = await call("/api/auth/register", { method: "POST", body: JSON.stringify({ email, password: "password-123" }) });
    assert.equal(r.status, 201);
    return { id: (await db.user.findUniqueOrThrow({ where: { email } })).id, cookie: r.cookie! };
  };
  const seedAsset = async (userId: string, kind: "PPTX" | "IMAGE", blocks: { sourceIndex: number; text: string; ocrConfidence?: number }[]) => {
    const id = crypto.randomUUID();
    await db.uploadedAsset.create({
      data: {
        id, userId, kind, status: "UPLOADED", originalName: `${kind}.bin`, mimeType: "x", storageKey: `users/${userId}/assets/${id}/f`,
        job: { create: { status: "READY" } },
        sourceBlocks: {
          create: blocks.map((b) => ({
            sourceKind: kind === "IMAGE" ? "PHOTO" : "SLIDE", sourceIndex: b.sourceIndex, text: b.text,
            ocrConfidence: b.ocrConfidence ?? null, lowConfidence: (b.ocrConfidence ?? 1) < 0.75,
          })),
        },
      },
    });
    return id;
  };

  try {
    const a = await register("a");
    const b = await register("b");
    const deck = await seedAsset(a.id, "PPTX", [
      { sourceIndex: 1, text: "Cell Biology\nMitochondria: Powerhouse of the cell\nRibosome: Site of protein synthesis in cells" },
      { sourceIndex: 2, text: "Genetics\nDNA: Carrier of genetic information in cells\nGene: Basic unit of heredity in organisms\nAllele: Variant form of a gene" },
    ]);
    const photo = await seedAsset(a.id, "IMAGE", [{ sourceIndex: 1, text: "Osmosis\nOsmosls: Diffusion of water across a membrane", ocrConfidence: 0.52 }]);
    const bAsset = await seedAsset(b.id, "PPTX", [{ sourceIndex: 1, text: "Secret\nB term: A private definition for user B" }]);

    // create + ownership
    assert.equal((await post("/api/reviewers", a.cookie, { title: "Bio", assetIds: [bAsset] })).status, 400, "can't build from another user's file");
    const created = await post("/api/reviewers", a.cookie, { title: "Bio", subject: "Science", assetIds: [deck] });
    assert.equal(created.status, 201);
    const rid = created.body.id as string;
    assert.equal((await call(`/api/reviewers/${rid}`, { cookie: b.cookie })).status, 404, "IDOR: B can't read A's reviewer");
    assert.ok(!(await call("/api/reviewers", { cookie: b.cookie })).body.reviewers.some((r: { id: string }) => r.id === rid));

    const detail = (await call(`/api/reviewers/${rid}`, { cookie: a.cookie })).body;
    assert.equal(detail.sections.length, 2);
    assert.equal(detail.sections[0].title, "Cell Biology");
    assert.equal(detail.sections[0].citations[0].sourceIndex, 1);
    assert.equal(detail.sections[0].citations[0].assetId, deck);

    // quiz: no answers leak; server grading; mastery + attempts atomic
    const quiz = await call(`/api/reviewers/${rid}/quiz?limit=50`, { cookie: a.cookie });
    assert.equal(quiz.status, 200);
    assert.ok(quiz.body.questions.length >= 5);
    assert.ok(quiz.body.questions.every((q: object) => !("answer" in q)), "answers never sent before grading");
    const qIds = quiz.body.questions.slice(0, 2).map((q: { id: string }) => q.id);
    const truth = await db.studyItem.findMany({ where: { id: { in: qIds } } });
    const right = (i: (typeof truth)[number]) => {
      const ans = i.answer as { kind: string; index?: number; value?: boolean; accepted?: string[] };
      return ans.kind === "choice" ? { index: ans.index } : ans.kind === "bool" ? { value: ans.value } : { text: ans.accepted![0] };
    };
    const submission = { answers: [{ studyItemId: truth[0]!.id, response: right(truth[0]!) }, { studyItemId: truth[1]!.id, response: { index: -1, value: !(truth[1]!.answer as { value?: boolean }).value, text: "zzz" } }] };
    assert.equal((await post(`/api/reviewers/${rid}/quiz`, b.cookie, submission)).status, 404, "IDOR: B can't submit on A's reviewer");
    const graded = await post(`/api/reviewers/${rid}/quiz`, a.cookie, submission);
    assert.equal(graded.status, 200);
    assert.equal(graded.body.correct, 1);
    assert.equal(graded.body.total, 2);
    assert.ok(graded.body.results[0].correctAnswer !== undefined && graded.body.results[0].source.assetId === deck);
    assert.equal((await db.studyAttempt.count({ where: { quizRunId: graded.body.quizRunId, userId: a.id } })), 2);
    assert.equal((await db.studyItem.findUniqueOrThrow({ where: { id: truth[0]!.id } })).mastery.toNumber(), 0.3);

    // flashcards: weak-first + rating
    const cards = (await call(`/api/reviewers/${rid}/flashcards`, { cookie: a.cookie })).body.cards;
    assert.ok(cards.length >= 5 && cards[0].back.length > 0);
    const card = cards.find((c: { front: string }) => c.front === "Mitochondria");
    assert.equal((await post(`/api/reviewers/${rid}/flashcards`, a.cookie, { studyItemId: card.id, rating: "MEH" })).status, 400);
    assert.equal((await post(`/api/reviewers/${rid}/flashcards`, b.cookie, { studyItemId: card.id, rating: "GOT_IT" })).status, 404);
    const rated = await post(`/api/reviewers/${rid}/flashcards`, a.cookie, { studyItemId: card.id, rating: "GOT_IT" });
    assert.deepEqual(rated.body, { mastery: 0.3, weight: 2.4 });
    const after = (await call(`/api/reviewers/${rid}/flashcards`, { cookie: a.cookie })).body.cards;
    assert.notEqual(after[0].id, card.id, "mastered card no longer first");

    // override survives regeneration; mastery survives regeneration
    const s0 = detail.sections[0].id as string;
    const overrideBody = { bullets: ["My own note"], keyTerms: [], definitions: [], formulas: [], explanation: "Mine", examples: [] };
    assert.equal((await patch(`/api/reviewers/${rid}/sections/${s0}`, b.cookie, { body: overrideBody })).status, 404, "IDOR: B can't edit");
    assert.equal((await patch(`/api/reviewers/${rid}/sections/${s0}`, a.cookie, { body: { bullets: "x" } })).status, 400);
    assert.equal((await patch(`/api/reviewers/${rid}/sections/${s0}`, a.cookie, { title: "My Cells", body: overrideBody })).status, 200);
    assert.equal((await post(`/api/reviewers/${rid}/sections/${s0}/regenerate`, a.cookie)).status, 200);
    const regen = (await call(`/api/reviewers/${rid}`, { cookie: a.cookie })).body.sections[0];
    assert.equal(regen.title, "My Cells", "edited title kept");
    assert.deepEqual(regen.body.bullets, ["My own note"], "override kept after regenerate");
    assert.equal((await db.studyItem.findUniqueOrThrow({ where: { id: card.id } })).mastery.toNumber(), 0.3, "mastery kept after regenerate");
    assert.equal((await patch(`/api/reviewers/${rid}/sections/${s0}`, a.cookie, { reset: true })).status, 200);
    assert.ok((await call(`/api/reviewers/${rid}`, { cookie: a.cookie })).body.sections[0].body.bullets.includes("Mitochondria: Powerhouse of the cell"));
    assert.equal((await post(`/api/reviewers/${rid}/quiz/regenerate`, a.cookie)).status, 200);
    assert.equal((await post(`/api/reviewers/${rid}/quiz/regenerate`, b.cookie)).status, 404);

    // merge + OCR correction + section regenerate
    assert.equal((await post(`/api/reviewers/${rid}/sources`, a.cookie, { assetIds: [bAsset] })).status, 400, "can't merge another user's file");
    assert.equal((await post(`/api/reviewers/${rid}/sources`, a.cookie, { assetIds: [photo, deck] })).body.added, 1, "already-merged file skipped");
    const merged = (await call(`/api/reviewers/${rid}`, { cookie: a.cookie })).body;
    assert.equal(merged.sections.length, 3);
    assert.equal(merged.files.length, 2);
    const photoSection = merged.sections[2];
    assert.equal(photoSection.citations[0].lowConfidence, true);
    const low = (await call(`/api/uploads/${photo}/blocks?lowConfidence=1`, { cookie: a.cookie })).body.blocks;
    assert.equal(low.length, 1);
    assert.equal((await call(`/api/uploads/${photo}/blocks`, { cookie: b.cookie })).body.blocks.length, 0, "B sees none of A's blocks");
    assert.equal((await patch(`/api/source-blocks/${low[0].id}`, b.cookie, { correctedText: "hacked" })).status, 404, "IDOR: B can't patch A's OCR");
    const fixed = await patch(`/api/source-blocks/${low[0].id}`, a.cookie, { correctedText: "Osmosis\nOsmosis: Diffusion of water across a membrane" });
    assert.deepEqual(fixed.body.affectedSectionIds, [photoSection.id]);
    await post(`/api/reviewers/${rid}/sections/${photoSection.id}/regenerate`, a.cookie);
    const fixedDetail = (await call(`/api/reviewers/${rid}`, { cookie: a.cookie })).body.sections[2];
    assert.deepEqual(fixedDetail.body.keyTerms, ["Osmosis"], "corrected OCR text used");
    assert.equal(fixedDetail.citations[0].lowConfidence, false);

    console.log("http: OK");
  } finally {
    await db.user.deleteMany({ where: { email: { startsWith: "check-", endsWith: "@example.test" } } });
    await db.$disconnect();
  }
}

// Regression: consecutive course labels must not hang the title logic (infinite-loop bug).
{
  const { draftSections: ds } = await import("../lib/reviewer/generate.ts");
  const [s] = ds([{ id: "x", assetId: "a", sourceKind: "PAGE", sourceIndex: 1, text: "A MODULE IN PUBLIC FINANCE\nLesson 3\nMODULE OVERVIEW\nMarket Failure and Government Intervention\nWhy markets fail to allocate resources efficiently" }]);
  assert.equal(s!.title, "Market Failure and Government Intervention");
  console.log("eyebrow regression: OK");
}
