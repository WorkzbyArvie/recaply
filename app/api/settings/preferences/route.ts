import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAuthUserId } from "@/lib/auth/session";
import { jsonError, log, readJson } from "@/lib/http";
import { toPreferencesDto } from "@/lib/preferences";
import { parsePreferencesPatch } from "@/lib/validation";

export async function GET() {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  // upsert self-heals a missing row (e.g. a user created outside the register flow).
  const pref = await db.userPreference.upsert({ where: { userId }, create: { userId }, update: {} });
  return NextResponse.json(toPreferencesDto(pref));
}

export async function PATCH(req: Request) {
  const userId = await getAuthUserId();
  if (!userId) return jsonError(401, "Not authenticated.");
  const parsed = parsePreferencesPatch(await readJson(req));
  if (!parsed.ok) return jsonError(400, parsed.error);
  const pref = await db.userPreference.upsert({
    where: { userId },
    create: { userId, ...parsed.value },
    update: parsed.value,
  });
  log("settings.preferences_updated", { userId, fields: Object.keys(parsed.value) });
  return NextResponse.json(toPreferencesDto(pref));
}
