import "server-only";
import { hash, verify } from "@node-rs/argon2";

// OWASP argon2id baseline: m=19 MiB, t=2, p=1. Algorithm defaults to argon2id.
const OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

export const hashPassword = (password: string) => hash(password, OPTIONS);

// Verified against when the email is unknown, so response time doesn't reveal account existence.
let dummyHash: Promise<string> | undefined;

export async function verifyPassword(storedHash: string | null, password: string): Promise<boolean> {
  const target = storedHash ?? (await (dummyHash ??= hash("dummy-password-for-timing", OPTIONS)));
  const ok = await verify(target, password).catch(() => false);
  return storedHash !== null && ok;
}
