import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/auth/rate-limit";
import { clientIp, jsonError, log, readJson } from "@/lib/http";
import { parseCredentials } from "@/lib/validation";

export async function POST(req: Request) {
  const ip = clientIp(req);
  const limit = await rateLimit(`register:${ip}`, 10, 60 * 60 * 1000);
  if (!limit.allowed) return jsonError(429, "Too many attempts. Try again later.", { "Retry-After": String(limit.retryAfterSec) });

  const parsed = parseCredentials(await readJson(req));
  if (!parsed.ok) return jsonError(400, parsed.error);
  const { email, password } = parsed.value;

  try {
    // Nested create runs in a single transaction: user + default preferences or nothing.
    const user = await db.user.create({
      data: { email, passwordHash: await hashPassword(password), preference: { create: {} } },
      select: { id: true },
    });
    await createSession(user.id, { userAgent: req.headers.get("user-agent"), ip });
    log("auth.register", { userId: user.id });
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      log("auth.register_conflict", { ip });
      return jsonError(400, "Unable to create an account with these details.");
    }
    throw err;
  }
}
