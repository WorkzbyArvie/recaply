// Loop 5 page check: every screen renders for its owner, is blocked for others, and server-renders the saved theme.
// Usage: node --env-file=.env scripts/check-loop5-http.ts http://localhost:3123
import assert from "node:assert/strict";
import prismaPkg from "@prisma/client";

const base = process.argv[2];
assert.ok(base, "pass base URL");
const db = new prismaPkg.PrismaClient();
const page = async (path: string, cookie?: string) => {
  const res = await fetch(base + path, { redirect: "manual", headers: cookie ? { cookie } : {} });
  return { status: res.status, location: res.headers.get("location"), html: res.status === 200 ? await res.text() : "" };
};
const json = (path: string, cookie: string, method: string, body: unknown) =>
  fetch(base + path, { method, headers: { "content-type": "application/json", origin: base, "x-real-ip": `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`, cookie }, body: JSON.stringify(body) });

const tag = Date.now();
try {
  // anonymous: app pages redirect to login; auth pages render
  assert.match((await page("/dashboard")).location ?? "", /\/login$/);
  assert.match((await page("/settings")).location ?? "", /\/login$/);
  const login = await page("/login");
  assert.equal(login.status, 200);
  assert.match(login.html, /data-theme="LIGHT"/);
  assert.match(login.html, /id="recaply-theme"/);
  assert.match(login.html, /<label for="email">Email<\/label>/, "visible label, not placeholder-only");

  const reg = async (who: string) => {
    const email = `check-${who}-${tag}@example.test`;
    const r = await fetch(base + "/api/auth/register", {
      method: "POST", headers: { "content-type": "application/json", origin: base, "x-real-ip": `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` },
      body: JSON.stringify({ email, password: "password-123" }),
    });
    assert.equal(r.status, 201);
    return { cookie: r.headers.get("set-cookie")!.split(";")[0]!, id: (await db.user.findUniqueOrThrow({ where: { email } })).id };
  };
  const a = await reg("a");
  const b = await reg("b");
  assert.match((await page("/login", a.cookie)).location ?? "", /\/dashboard$/, "signed-in users skip login");

  // theme server-rendered from saved prefs (no flash)
  assert.equal((await json("/api/settings/preferences", a.cookie, "PATCH", { themeMode: "DARK", accentHex: "#10B981", comfortPreset: "CALM", fontScale: 1.2 })).status, 200);
  const dash = await page("/dashboard", a.cookie);
  assert.equal(dash.status, 200);
  assert.match(dash.html, /data-theme="DARK"/);
  assert.match(dash.html, /data-comfort="CALM"/);
  assert.match(dash.html, /--neu-accent:#10B981/);
  assert.match(dash.html, /--font-scale:1.2/);
  assert.match((await page("/dashboard", b.cookie)).html, /data-theme="LIGHT"/, "B keeps its own theme");
  assert.match((await page("/settings", a.cookie)).html, /Accent color/);

  // seed a reviewer for A, render workspace; B gets 404
  const assetId = crypto.randomUUID();
  await db.uploadedAsset.create({
    data: {
      id: assetId, userId: a.id, kind: "PPTX", status: "UPLOADED", originalName: "Bio.pptx", mimeType: "x", storageKey: `users/${a.id}/assets/${assetId}/f`,
      job: { create: { status: "READY" } },
      sourceBlocks: { create: [{ sourceKind: "SLIDE", sourceIndex: 1, text: "Cells\nMitochondria: Powerhouse of the cell" }] },
    },
  });
  const created = await json("/api/reviewers", a.cookie, "POST", { title: "Bio Review", assetIds: [assetId] });
  const { id: rid } = (await created.json()) as { id: string };
  const ws = await page(`/reviewers/${rid}`, a.cookie);
  assert.equal(ws.status, 200);
  for (const label of ["Quick Scan", "Guided Notes", "Flashcards", "Practice Quiz", "Low-Strain"]) assert.ok(ws.html.includes(label), `mode tab ${label}`);
  assert.match(ws.html, /role="tablist"/);
  assert.match(ws.html, /class="key-term">Mitochondria/);
  assert.match(ws.html, /Bio Review/);
  assert.equal((await page(`/reviewers/${rid}`, b.cookie)).status, 404, "IDOR: B can't open A's workspace");
  assert.equal((await page(`/reviewers/${rid}/print`, b.cookie)).status, 404, "IDOR: B can't export A's reviewer");
  const exported = await page(`/reviewers/${rid}/print`, a.cookie);
  assert.equal(exported.status, 200);
  assert.match(exported.html, /Answer key|Flashcards|Contents/, "owner export renders");
  assert.equal((await page(`/reviewers/not-a-uuid`, a.cookie)).status, 404);
  assert.ok((await page("/dashboard", a.cookie)).html.includes("Bio Review"));
  assert.ok(!(await page("/dashboard", b.cookie)).html.includes("Bio Review"), "B's dashboard doesn't list A's reviewer");
  console.log("pages: OK");
} finally {
  await db.user.deleteMany({ where: { email: { startsWith: "check-", endsWith: "@example.test" } } });
  await db.$disconnect();
}
