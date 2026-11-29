// Section/item persistence shared by the API (rule-based path) and the worker (AI path).
// Worker-safe: relative imports only, no server-only, Prisma passed in.
import prismaPkg, { type Prisma } from "@prisma/client";
import { draftItems, type Definition, type SectionBody, type SectionDraft, type SourceInput } from "./generate.ts";

type Tx = Prisma.TransactionClient;
const { Prisma: P } = prismaPkg;

/** Ordered, user-scoped source text (corrected OCR text wins). */
export async function loadBlocks(tx: Tx, userId: string, where: { assetIds?: string[]; blockIds?: string[] }, assetOrder: string[]) {
  const blocks = await tx.sourceBlock.findMany({
    where: { userId, ...(where.assetIds && { assetId: { in: where.assetIds } }), ...(where.blockIds && { id: { in: where.blockIds } }) },
    select: { id: true, assetId: true, sourceKind: true, sourceIndex: true, blockOrder: true, text: true, correctedText: true },
  });
  const pos = new Map(assetOrder.map((id, i) => [id, i]));
  return blocks
    .sort((a, b) => (pos.get(a.assetId) ?? 0) - (pos.get(b.assetId) ?? 0) || a.sourceIndex - b.sourceIndex || a.blockOrder - b.blockOrder)
    .map((b): SourceInput => ({ id: b.id, assetId: b.assetId, sourceKind: b.sourceKind, sourceIndex: b.sourceIndex, text: b.correctedText ?? b.text }));
}

/** Appends drafted sections (and their citations) after the reviewer's existing ones. */
export async function appendDrafts(tx: Tx, userId: string, reviewerId: string, drafts: SectionDraft[]) {
  if (drafts.length === 0) return [];
  const last = await tx.reviewerSection.aggregate({ where: { userId, reviewerId }, _max: { position: true } });
  const start = (last._max.position ?? -1) + 1;
  const created = await tx.reviewerSection.createManyAndReturn({
    data: drafts.map((d, i) => ({ userId, reviewerId, position: start + i, title: d.title, generatedBody: d.body as Prisma.InputJsonValue })),
    select: { id: true, position: true },
  });
  const idByPos = new Map(created.map((c) => [c.position, c.id]));
  await tx.sectionSource.createMany({
    data: drafts.flatMap((d, i) => d.sourceBlockIds.map((sourceBlockId) => ({ userId, sectionId: idByPos.get(start + i)!, sourceBlockId }))),
    skipDuplicates: true,
  });
  return created.map((c) => c.id);
}

/** Assets of this reviewer that already have sections (so merges only generate the new files). */
export async function coveredAssetIds(tx: Tx, userId: string, reviewerId: string): Promise<Set<string>> {
  const rows = await tx.sectionSource.findMany({
    where: { userId, section: { reviewerId } },
    select: { sourceBlock: { select: { assetId: true } } },
    distinct: ["sourceBlockId"],
  });
  return new Set(rows.map((r) => r.sourceBlock.assetId));
}

/**
 * Rebuild study items for the given sections from their generatedBody (AI items or rule-derived).
 * Items are matched by (section, type, prompt) so mastery/attempt history survives regeneration.
 */
export async function syncItems(tx: Tx, userId: string, reviewerId: string, sectionIds: string[] | "all", seed = 0) {
  const sections = await tx.reviewerSection.findMany({ where: { userId, reviewerId }, select: { id: true, generatedBody: true } });
  const pool: Definition[] = sections.flatMap((s) => (s.generatedBody as SectionBody).definitions);
  const targets = sectionIds === "all" ? sections : sections.filter((s) => sectionIds.includes(s.id));

  const existing = await tx.studyItem.findMany({
    where: { userId, reviewerId, sectionId: { in: targets.map((s) => s.id) } },
    select: { id: true, sectionId: true, type: true, prompt: true },
  });
  const byKey = new Map(existing.map((e) => [`${e.sectionId}|${e.type}|${e.prompt}`, e.id]));
  const keep = new Set<string>();
  const toCreate: Prisma.StudyItemCreateManyInput[] = [];

  for (const s of targets) {
    for (const d of draftItems(s.generatedBody as SectionBody, pool, seed)) {
      const key = `${s.id}|${d.type}|${d.prompt}`;
      if (keep.has(key)) continue;
      keep.add(key);
      const data = { choices: d.choices ?? P.DbNull, answer: d.answer, explanation: d.explanation, sourceBlockId: d.sourceBlockId };
      const id = byKey.get(key);
      if (id) await tx.studyItem.update({ where: { userId_id: { userId, id } }, data });
      else toCreate.push({ userId, reviewerId, sectionId: s.id, type: d.type, prompt: d.prompt, ...data });
    }
  }
  const stale = existing.filter((e) => !keep.has(`${e.sectionId}|${e.type}|${e.prompt}`)).map((e) => e.id);
  if (stale.length) await tx.studyItem.deleteMany({ where: { userId, id: { in: stale } } });
  if (toCreate.length) await tx.studyItem.createMany({ data: toCreate });
}

/** Never send AI answer keys to the browser: items live only in the stored body. */
export function publicBody(body: SectionBody): Omit<SectionBody, "items"> {
  const { items: _items, ...rest } = body;
  return rest;
}
