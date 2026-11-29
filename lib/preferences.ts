import "server-only";
import type { UserPreference } from "@prisma/client";

export type PreferencesDto = {
  themeMode: UserPreference["themeMode"];
  accentHex: string;
  comfortPreset: UserPreference["comfortPreset"];
  fontScale: number;
  updatedAt: string;
};

export const toPreferencesDto = (p: UserPreference): PreferencesDto => ({
  themeMode: p.themeMode,
  accentHex: p.accentHex,
  comfortPreset: p.comfortPreset,
  fontScale: p.fontScale.toNumber(),
  updatedAt: p.updatedAt.toISOString(),
});
