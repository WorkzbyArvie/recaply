import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifyPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/auth/rate-limit";
import { clientIp, jsonError, log, readJson } from "@/lib/http";
import { parseCredentials } from "@/lib/validation";

const INVALID = "Invalid email or password.";

export async function POST(req: Request) {
  const ip = clientIp(req);
  const ipLimit = await rateLimit(`login:ip:${ip}`, 50, 15 * 60 * 1000);
  if (!ipLimit.allowed) return jsonError(429, "Too many attempts. Try again later.", { "Retry-After": String(ipLimit.retryAfterSec) });

  const parsed = parseCredentials(await readJson(req));
  if (!parsed.ok) return jsonError(401, INVALID);
  const { email, password } = parsed.value;

  const acctLimit = await rateLimit(`login:acct:${ip}:${email}`, 10, 15 * 60 * 1000);
  if (!acctLimit.allowed) return jsonError(429, "Too many attempts. Try again later.", { "Retry-After": String(acctLimit.retryAfterSec) });

  const user = await db.user.findUnique({ where: { email }, select: { id: true, passwordHash: true } });
  if (!(await verifyPassword(user?.passwordHash ?? null, password)) || !user) {
    log("auth.login_failed", { ip });
    return jsonError(401, INVALID);
  }
  await createSession(user.id, { userAgent: req.headers.get("user-agent"), ip });
  log("auth.login", { userId: user.id });
  return NextResponse.json({ ok: true });
}
