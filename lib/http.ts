import "server-only";
import { NextResponse } from "next/server";

export const jsonError = (status: number, error: string, headers?: HeadersInit) =>
  NextResponse.json({ error }, { status, headers });

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}

/**
 * Client IP for rate limiting. Forwarding headers are client-controlled unless a proxy overwrites them,
 * so they're only honoured when TRUST_PROXY=true (e.g. on Vercel or behind your own reverse proxy).
 */
export function clientIp(req: Request): string {
  if (process.env.TRUST_PROXY !== "true") return "direct";
  return req.headers.get("x-real-ip")?.trim() || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

export function log(event: string, fields: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ ts: new Date().toISOString(), event, ...fields }));
}
