// Loop 2 self-check: validation units + live HTTP isolation checks.
// Usage: node scripts/check-loop2.ts [baseUrl]   (dev server must be running for HTTP part)
import assert from "node:assert/strict";
import { normalizeEmail, parseCredentials, parsePreferencesPatch } from "../lib/validation.ts";

assert.equal(normalizeEmail("  Foo@Example.COM "), "foo@example.com");
assert.equal(parseCredentials({ email: "a@b.co", password: "short" }).ok, false);
assert.equal(parseCredentials({ email: "nope", password: "longenough" }).ok, false);
assert.deepEqual(parseCredentials({ email: " A@B.co ", password: "longenough" }), {
  ok: true,
  value: { email: "a@b.co", password: "longenough" },
});
assert.equal(parsePreferencesPatch({ accentHex: "#12345" }).ok, false);
assert.equal(parsePreferencesPatch({ accentHex: "red" }).ok, false);
assert.equal(parsePreferencesPatch({ themeMode: "NEON" }).ok, false);
assert.equal(parsePreferencesPatch({ fontScale: 3 }).ok, false);
assert.equal(parsePreferencesPatch({ userId: "x", themeMode: "DARK" }).ok, false, "userId must be rejected");
assert.equal(parsePreferencesPatch({}).ok, false);
assert.deepEqual(parsePreferencesPatch({ themeMode: "DARK", accentHex: "#ff00aa", fontScale: 1.234 }), {
  ok: true,
  value: { themeMode: "DARK", accentHex: "#FF00AA", fontScale: 1.23 },
});
console.log("validation: OK");

const base = process.argv[2];
if (base) {
  const headers = { "content-type": "application/json", origin: base, "x-real-ip": `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` };
  const call = async (path: string, init: RequestInit & { cookie?: string } = {}) => {
    const res = await fetch(base + path, {
      ...init,
      headers: { ...headers, ...(init.cookie ? { cookie: init.cookie } : {}) },
    });
    const cookie = res.headers.get("set-cookie")?.split(";")[0];
    return { status: res.status, body: await res.json().catch(() => null), cookie };
  };
  const tag = Date.now();
  const a = { email: `check-a-${tag}@example.test`, password: "password-a-123" };
  const b = { email: `check-b-${tag}@example.test`, password: "password-b-123" };

  const regA = await call("/api/auth/register", { method: "POST", body: JSON.stringify(a) });
  assert.equal(regA.status, 201);
  const regB = await call("/api/auth/register", { method: "POST", body: JSON.stringify(b) });
  assert.equal(regB.status, 201);
  const dup = await call("/api/auth/register", { method: "POST", body: JSON.stringify({ ...a, email: a.email.toUpperCase() }) });
  assert.equal(dup.status, 400, "duplicate (case-insensitive) email rejected");

  const wrongPw = await call("/api/auth/login", { method: "POST", body: JSON.stringify({ ...a, password: "wrong-password" }) });
  const noUser = await call("/api/auth/login", { method: "POST", body: JSON.stringify({ email: `ghost-${tag}@example.test`, password: "whatever123" }) });
  assert.equal(wrongPw.status, 401);
  assert.deepEqual(wrongPw.body, noUser.body, "uniform login error");

  const loginA = await call("/api/auth/login", { method: "POST", body: JSON.stringify(a) });
  assert.equal(loginA.status, 200);
  const cookieA = loginA.cookie!;
  const cookieB = regB.cookie!;

  assert.equal((await call("/api/settings/preferences")).status, 401, "anon blocked");
  const defaults = await call("/api/settings/preferences", { cookie: cookieA });
  assert.equal(defaults.status, 200);
  assert.equal(defaults.body.themeMode, "LIGHT");

  const patched = await call("/api/settings/preferences", {
    method: "PATCH", cookie: cookieA, body: JSON.stringify({ themeMode: "DARK", accentHex: "#ff00aa" }),
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.accentHex, "#FF00AA");
  const bPrefs = await call("/api/settings/preferences", { cookie: cookieB });
  assert.equal(bPrefs.body.themeMode, "LIGHT", "user B unaffected by A's change");

  const csrf = await fetch(base + "/api/settings/preferences", {
    method: "PATCH", headers: { "content-type": "application/json", origin: "https://evil.test", cookie: cookieA },
    body: JSON.stringify({ themeMode: "LIGHT" }),
  });
  assert.equal(csrf.status, 403, "cross-origin mutation blocked");

  assert.equal((await call("/api/auth/logout", { method: "POST", cookie: cookieA })).status, 200);
  assert.equal((await call("/api/settings/preferences", { cookie: cookieA })).status, 401, "session revoked on logout");
  console.log(`http: OK (test users ${a.email}, ${b.email})`);
}
