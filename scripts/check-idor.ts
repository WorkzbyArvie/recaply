// Loop 6 isolation sweep: every id-bearing route, as an anonymous caller and as another user.
// Also covers deletes, retry and the shared rate limiter.
// Usage: node --env-file=.env scripts/check-idor.ts http://localhost:3123
import assert from "node:assert/strict";
import prismaPkg from "@prisma/client";

const base = process.argv[2];
assert.ok(base, "pass base URL");
const db = new prismaPkg.PrismaClient();
const randomIp = () => `10.8.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

const call = async (method: string, path: string, opts: { cookie?: string; body?: unknown; ip?: string } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json", origin: base, "x-real-ip": opts.ip ?? randomIp(), ...(opts.cookie ? { cookie: opts.cookie } : {}) },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as Record<string, unknown> | null, cookie: res.headers.get("set-cookie")?.split(";")[0] };
};
const tag = Date.now();
const register = async (who: string) => {
  const email = `check-${who}-${tag}@example.test`;
  const r = await call("POST", "/api/auth/register", { body: { email, password: "password-123" } });
  assert.equal(r.status, 201);
  return { email, cookie: r.cookie!, id: (await db.user.findUniqueOrThrow({ where: { email } })).id };
};
const seedAsset = (userId: string, opts: { status?: "READY" | "FAILED" | null; batchId?: string; text?: string } = {}) => {
  const id = crypto.randomUUID();
  return db.uploadedAsset
    .create({
      data: {
        id, userId, kind: opts.batchId ? "IMAGE" : "PPTX", status: opts.status === null ? "PENDING_UPLOAD" : "UPLOADED",
        originalName: "f", mimeType: "x", storageKey: `users/${userId}/assets/${id}/f`, batchId: opts.batchId ?? null,
        ...(opts.status && { job: { create: { status: opts.status, errorMessage: opts.status === "FAILED" ? "x" : null } } }),
        ...(opts.text && { sourceBlocks: { create: [{ sourceKind: "SLIDE", sourceIndex: 1, text: opts.text, ocrConfidence: 0.5, lowConfidence: true }] } }),
      },
    })
    .then(() => id);
};

try {
  const a = await register("a");
  const b = await register("b");
  const text = "Cells\nMitochondria: Powerhouse of the living cell\nRibosome: Factory that builds cell proteins\nNucleus: Control center of the cell\nGolgi: Packages and ships cell products";
  const asset = await seedAsset(a.id, { status: "READY", text });
  const failed = await seedAsset(a.id, { status: "FAILED" });
  const batchId = crypto.randomUUID();
  const batchAsset = await seedAsset(a.id, { status: null, batchId });
  const bAsset = await seedAsset(b.id, { status: "READY", text: "X\nSecret term: A private definition of the term" });

  const rid = (await call("POST", "/api/reviewers", { cookie: a.cookie, body: { title: "A only", assetIds: [asset] } })).body!.id as string;
  const section = await db.reviewerSection.findFirstOrThrow({ where: { reviewerId: rid } });
  const card = await db.studyItem.findFirstOrThrow({ where: { reviewerId: rid, type: "FLASHCARD" } });
  const question = await db.studyItem.findFirstOrThrow({ where: { reviewerId: rid, type: "MULTIPLE_CHOICE" } });
  const block = await db.sourceBlock.findFirstOrThrow({ where: { assetId: asset } });
  const snapshot = async () => ({
    assets: await db.uploadedAsset.count({ where: { userId: a.id } }),
    reviewers: await db.reviewer.count({ where: { userId: a.id } }),
    items: await db.studyItem.count({ where: { userId: a.id } }),
    attempts: await db.studyAttempt.count({ where: { userId: a.id } }),
    section: JSON.stringify((await db.reviewerSection.findUniqueOrThrow({ where: { id: section.id } })).overrideBody),
    block: (await db.sourceBlock.findUniqueOrThrow({ where: { id: block.id } })).correctedText,
    batch: (await db.uploadedAsset.findUniqueOrThrow({ where: { id: batchAsset } })).rotation,
    failedJob: (await db.extractionJob.findUniqueOrThrow({ where: { assetId: failed } })).status,
    mastery: (await db.studyItem.findUniqueOrThrow({ where: { id: card.id } })).mastery.toString(),
  });
  const before = await snapshot();

  // [method, path, body, ok statuses for an attacker]
  const r = `/api/reviewers/${rid}`;
  const routes: [string, string, unknown, number[]][] = [
    ["GET", `/api/uploads/${asset}`, undefined, [404]],
    ["DELETE", `/api/uploads/${asset}`, undefined, [404]],
    ["POST", `/api/uploads/${batchAsset}/complete`, undefined, [404]],
    ["POST", `/api/uploads/${failed}/retry`, undefined, [409]], // same reply as for a nonexistent job
    ["PATCH", `/api/batches/${batchId}`, { items: [{ assetId: batchAsset, rotation: 90 }] }, [404]],
    ["POST", `/api/batches/${batchId}/process`, undefined, [404]],
    ["GET", r, undefined, [404]],
    ["DELETE", r, undefined, [404]],
    ["POST", `${r}/sources`, { assetIds: [bAsset] }, [404]],
    ["PATCH", `${r}/sections/${section.id}`, { title: "pwned" }, [404]],
    ["POST", `${r}/sections/${section.id}/regenerate`, undefined, [404]],
    ["POST", `${r}/quiz`, { answers: [{ studyItemId: question.id, response: { index: 0 } }] }, [404]],
    ["POST", `${r}/quiz/regenerate`, undefined, [404]],
    ["POST", `${r}/retry`, undefined, [409]], // same reply as for a reviewer that never failed
    ["POST", `${r}/flashcards`, { studyItemId: card.id, rating: "GOT_IT" }, [404]],
    ["PATCH", `/api/source-blocks/${block.id}`, { correctedText: "pwned" }, [404]],
    ["POST", "/api/reviewers", { title: "steal", assetIds: [asset] }, [400]],
  ];
  // Scoped list endpoints answer 200 but must return nothing of A's.
  const lists: [string, string][] = [
    [`/api/uploads/${asset}/blocks`, "blocks"],
    [`${r}/quiz`, "questions"],
    [`${r}/flashcards`, "cards"],
    ["/api/reviewers", "reviewers"],
  ];

  for (const [method, path, body, ok] of routes) {
    const anon = await call(method, path, { body });
    assert.equal(anon.status, 401, `anon ${method} ${path} -> ${anon.status}`);
    const res = await call(method, path, { cookie: b.cookie, body });
    assert.ok(ok.includes(res.status), `B ${method} ${path} -> ${res.status}`);
  }
  for (const [path, key] of lists) {
    assert.equal((await call("GET", path)).status, 401, `anon GET ${path}`);
    const res = await call("GET", path, { cookie: b.cookie });
    assert.equal(res.status, 200);
    const rows = res.body![key] as { id: string }[];
    assert.ok(!rows.some((x) => x.id === rid || x.id === block.id || x.id === card.id || x.id === question.id), `B sees A's data via ${path}`);
    if (path !== "/api/reviewers") assert.equal(rows.length, 0, `B list ${path} not empty`);
  }
  assert.deepEqual(await snapshot(), before, "A's data unchanged after every attack");
  console.log(`idor: OK (${routes.length + lists.length} routes × anon + other user)`);

  // ---- owner flows: retry, delete reviewer, delete asset (cascade)
  assert.equal((await call("POST", `/api/uploads/${failed}/retry`, { cookie: a.cookie })).status, 200);
  assert.equal((await db.extractionJob.findUniqueOrThrow({ where: { assetId: failed } })).status, "QUEUED");
  assert.equal((await call("POST", `/api/uploads/${failed}/retry`, { cookie: a.cookie })).status, 409, "only FAILED jobs retry");
  assert.equal((await call("DELETE", r, { cookie: a.cookie })).status, 200);
  assert.equal(await db.studyItem.count({ where: { reviewerId: rid } }), 0, "reviewer delete cascades items");
  assert.equal(await db.uploadedAsset.count({ where: { id: asset } }), 1, "files kept when reviewer deleted");
  assert.equal((await call("DELETE", `/api/uploads/${asset}`, { cookie: a.cookie })).status, 200);
  assert.equal(await db.sourceBlock.count({ where: { assetId: asset } }), 0, "asset delete cascades blocks");
  assert.equal((await call("GET", `/api/uploads/${asset}`, { cookie: a.cookie })).status, 404);
  console.log("owner flows: OK");

  // ---- shared rate limiter: 10 bad logins per ip+account, then 429 with Retry-After
  const ip = randomIp();
  const statuses: number[] = [];
  for (let i = 0; i < 11; i++) statuses.push((await call("POST", "/api/auth/login", { ip, body: { email: a.email, password: "wrong-password" } })).status);
  assert.deepEqual(statuses, [...Array(10).fill(401), 429]);
  const row = await db.rateLimit.findUniqueOrThrow({ where: { key: `login:acct:${ip}:${a.email}` } });
  assert.equal(row.count, 11);
  assert.equal((await call("POST", "/api/auth/login", { ip: randomIp(), body: { email: a.email, password: "password-123" } })).status, 200, "other IPs unaffected");
  console.log("rate limit: OK (stored in Postgres)");
} finally {
  await db.rateLimit.deleteMany({ where: { key: { contains: "@example.test" } } });
  await db.user.deleteMany({ where: { email: { startsWith: "check-", endsWith: "@example.test" } } });
  await db.$disconnect();
}
