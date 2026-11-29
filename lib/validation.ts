// Dependency-free input validation for API trust boundaries.
// Kept free of framework imports so scripts/check-loop2.ts can run it directly.

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export const THEME_MODES = ["LIGHT", "DARK", "SYSTEM"] as const;
export const COMFORT_PRESETS = ["STANDARD", "CALM"] as const;
export type ThemeModeValue = (typeof THEME_MODES)[number];
export type ComfortPresetValue = (typeof COMFORT_PRESETS)[number];

export const FONT_SCALE_MIN = 0.85;
export const FONT_SCALE_MAX = 1.5;
const HEX_RE = /^#[0-9A-Fa-f]{6}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export type Credentials = { email: string; password: string };

export function parseCredentials(body: unknown): Result<Credentials> {
  if (typeof body !== "object" || body === null) return { ok: false, error: "Invalid request body." };
  const { email, password } = body as Record<string, unknown>;
  if (typeof email !== "string" || typeof password !== "string") {
    return { ok: false, error: "Email and password are required." };
  }
  const normalized = normalizeEmail(email);
  if (normalized.length > 254 || !EMAIL_RE.test(normalized)) return { ok: false, error: "Enter a valid email address." };
  if (password.length < 8 || password.length > 128) {
    return { ok: false, error: "Password must be 8–128 characters." };
  }
  return { ok: true, value: { email: normalized, password } };
}

export type PreferencesPatch = {
  themeMode?: ThemeModeValue;
  accentHex?: string;
  comfortPreset?: ComfortPresetValue;
  fontScale?: number;
};

const PATCH_KEYS = new Set(["themeMode", "accentHex", "comfortPreset", "fontScale"]);

export function parsePreferencesPatch(body: unknown): Result<PreferencesPatch> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, error: "Invalid request body." };
  }
  const input = body as Record<string, unknown>;
  const unknownKey = Object.keys(input).find((k) => !PATCH_KEYS.has(k));
  if (unknownKey) return { ok: false, error: `Unknown field: ${unknownKey}.` };

  const out: PreferencesPatch = {};
  if (input.themeMode !== undefined) {
    if (!THEME_MODES.includes(input.themeMode as ThemeModeValue)) return { ok: false, error: "Invalid themeMode." };
    out.themeMode = input.themeMode as ThemeModeValue;
  }
  if (input.comfortPreset !== undefined) {
    if (!COMFORT_PRESETS.includes(input.comfortPreset as ComfortPresetValue)) {
      return { ok: false, error: "Invalid comfortPreset." };
    }
    out.comfortPreset = input.comfortPreset as ComfortPresetValue;
  }
  if (input.accentHex !== undefined) {
    if (typeof input.accentHex !== "string" || !HEX_RE.test(input.accentHex)) {
      return { ok: false, error: "accentHex must look like #RRGGBB." };
    }
    out.accentHex = input.accentHex.toUpperCase();
  }
  if (input.fontScale !== undefined) {
    const n = input.fontScale;
    if (typeof n !== "number" || !Number.isFinite(n) || n < FONT_SCALE_MIN || n > FONT_SCALE_MAX) {
      return { ok: false, error: `fontScale must be between ${FONT_SCALE_MIN} and ${FONT_SCALE_MAX}.` };
    }
    out.fontScale = Math.round(n * 100) / 100;
  }
  if (Object.keys(out).length === 0) return { ok: false, error: "No preference fields provided." };
  return { ok: true, value: out };
}
