// Loop 3 HTTP isolation check (no storage credentials needed: uses PENDING assets only).
// Usage: node --env-file=.env scripts/check-loop3-http.ts http://localhost:3123
import assert from "node:assert/strict";
import prismaPkg from "@prisma/client";

const base = process.argv[2];
assert.ok(base, "pass base URL");
const db = new prismaPkg.PrismaClient();

const call = async (path: string, init: RequestInit & { cookie?: string } = {}) => {
  const res = await fetch(base + path, {
    ...init,
    headers: { "content-type": "application/json", origin: base, "x-real-ip": `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`, ...(init.cookie ? { cookie: init.cookie } : {}) },
  });
  return { status: res.status, body: await res.json().catch(() => null), cookie: res.headers.get("set-cookie")?.split(";")[0] };
};
const tag = Date.now();
const register = async (who: string) => {
  const email = `check-${who}-${tag}@example.test`;
  const r = await call("/api/auth/register", { method: "POST", body: JSON.stringify({ email, password: "password-123" }) });
  assert.equal(r.status, 201);
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  return { id: user.id, cookie: r.cookie! };
};

try {
  const a = await register("a");
  const b = await register("b");
  const batchId = crypto.randomUUID();
  const assetId = crypto.randomUUID();
  await db.uploadedAsset.create({
    data: { id: assetId, userId: a.id, kind: "IMAGE", originalName: "p.jpg", mimeType: "image/jpeg", storageKey: `users/${a.id}/assets/${assetId}/p.jpg`, batchId },
  });

  assert.equal((await call(`/api/uploads/${assetId}`)).status, 401, "anon blocked");
  const own = await call(`/api/uploads/${assetId}`, { cookie: a.cookie });
  assert.equal(own.status, 200);
  assert.equal(own.body.storageKey, undefined, "storage key never exposed");
  assert.equal((await call(`/api/uploads/${assetId}`, { cookie: b.cookie })).status, 404, "IDOR: B can't read A's asset");
  assert.equal((await call(`/api/uploads/${assetId}/complete`, { method: "POST", cookie: b.cookie })).status, 404, "IDOR: B can't complete A's asset");
  const arrange = { method: "PATCH", body: JSON.stringify({ items: [{ assetId, rotation: 90 }] }) };
  assert.equal((await call(`/api/batches/${batchId}`, { ...arrange, cookie: b.cookie })).status, 404, "IDOR: B can't rearrange A's batch");
  assert.equal((await call(`/api/batches/${batchId}/process`, { method: "POST", cookie: b.cookie })).status, 404, "IDOR: B can't process A's batch");
  assert.equal((await call(`/api/batches/${batchId}`, { ...arrange, cookie: a.cookie })).status, 200);
  assert.equal((await db.uploadedAsset.findUniqueOrThrow({ where: { id: assetId } })).rotation, 90);
  assert.equal((await call(`/api/batches/${batchId}/process`, { method: "POST", cookie: a.cookie })).status, 409, "not uploaded yet");
  assert.equal((await call("/api/uploads", { method: "POST", cookie: a.cookie, body: JSON.stringify({ files: [{ name: "x.exe", sizeBytes: 5 }] }) })).status, 400);

  // DB-level guard: a job pointing at A's asset but owned by B must be rejected by the composite FK.
  await assert.rejects(db.extractionJob.create({ data: { userId: b.id, assetId } }), "composite FK blocks cross-user job");
  console.log("http isolation: OK");
} finally {
  await db.user.deleteMany({ where: { email: { startsWith: "check-", endsWith: "@example.test" } } });
  await db.$disconnect();
}
