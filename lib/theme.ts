// Theme engine: single source of truth for every UI color. Pure; runs on server (layout) and client (live Settings).
// globals.css only consumes the --neu-* variables generated here.

export type ThemeModeValue = "LIGHT" | "DARK" | "SYSTEM";
export type ComfortPresetValue = "STANDARD" | "CALM";
export type ThemePrefs = { themeMode: ThemeModeValue; accentHex: string; comfortPreset: ComfortPresetValue; fontScale: number };

export const DEFAULT_PREFS: ThemePrefs = { themeMode: "LIGHT", accentHex: "#7C3AED", comfortPreset: "STANDARD", fontScale: 1 };

/** Curated accent swatches offered in Settings (user data, not theme tokens). */
export const ACCENT_SWATCHES = ["#7C3AED", "#6C8CFF", "#EC4899", "#0EA5E9", "#10B981", "#F59E0B", "#EF4444", "#64748B"];

type Palette = { bg: string; surface: string; ink: string; muted: string; light: string; dark: string; border: string; danger: string; success: string };

export const PALETTES: Record<"light" | "dark", Palette> = {
  light: {
    bg: "#ECE9FA", // soft lavender base
    surface: "#F7F5FE", // flat reading panel
    ink: "#2A2550", // deep indigo ink
    muted: "#5A5480",
    light: "#FFFFFF", // top-left highlight
    dark: "#CAC2EC", // lavender-tinted bottom-right shadow
    border: "#DCD6F5",
    danger: "#A61B4B",
    success: "#1A6B43",
  },
  dark: {
    bg: "#24223A", // deep indigo slate, never #000 so both shadows stay visible
    surface: "#2C2A45",
    ink: "#ECEAF7", // low-glare off-white
    muted: "#B0ACCB",
    light: "#37345E", // soft violet rim light
    dark: "#06050C",
    border: "#3C3961",
    danger: "#FF9BB8",
    success: "#74D6A4",
  },
};

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;
export const isHex = (s: string) => HEX_RE.test(s);

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const toHex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase()}`;

/** WCAG 2.x relative luminance. */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const mix = (a: string, b: string, t: number) => {
  const [x, y] = [rgb(a), rgb(b)];
  return toHex(x.map((v, i) => v + (y[i]! - v) * t));
};

/** Text color for content sitting ON the accent (buttons): whichever of near-black / white contrasts more. */
export function accentContrast(accent: string): string {
  // Pure black is the fallback: max(contrast vs black, vs white) is always >= 4.58, so AA is guaranteed.
  // White first: it reads best on saturated accents.
  return ["#FFFFFF", "#11151C", "#000000"].find((c) => contrast(accent, c) >= 4.5) ?? "#000000";
}

/** Accent usable as text/focus ring on this palette: nudged toward ink until it reaches 4.5:1 on bg and surface. */
export function accentInk(accent: string, p: Palette): string {
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const c = mix(accent, p.ink, t);
    if (contrast(c, p.bg) >= 4.5 && contrast(c, p.surface) >= 4.5) return c;
  }
  return p.ink;
}

/** Rotate hue in HSL space; used to derive the gradient's second stop from the user's accent. */
export function rotateHue(hex: string, deg: number): string {
  const [r, g, b] = rgb(hex).map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return hex.toUpperCase();
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (((h * 60 + deg) % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r1, g1, b1] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return toHex([r1 + m, g1 + m, b1 + m].map((v) => v * 255));
}

/**
 * Second gradient stop: accent shifted ~45° toward pink, then darkened/lightened just enough
 * that the button text still passes AA on it. Text on the gradient is always AA on both stops.
 */
export function accentEnd(accent: string): string {
  const text = accentContrast(accent);
  const toward = text === "#FFFFFF" ? "#000000" : "#FFFFFF";
  const rotated = rotateHue(accent, 45);
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const c = mix(rotated, toward, t);
    if (contrast(text, c) >= 4.5) return c;
  }
  return accent;
}

function vars(p: Palette, accent: string) {
  const end = accentEnd(accent);
  const gradient = `linear-gradient(135deg, ${accent} 0%, ${end} 100%)`;
  return [
    `--neu-bg:${p.bg}`,
    `--neu-surface:${p.surface}`,
    `--neu-ink:${p.ink}`,
    `--neu-muted:${p.muted}`,
    `--neu-light:${p.light}`,
    `--neu-dark:${p.dark}`,
    `--neu-border:${p.border}`,
    `--neu-danger:${p.danger}`,
    `--neu-success:${p.success}`,
    `--neu-accent:${accent}`,
    `--neu-accent-contrast:${accentContrast(accent)}`,
    `--neu-accent-ink:${accentInk(accent, p)}`,
    `--neu-accent-soft:${mix(p.bg, accent, 0.18)}`,
    `--neu-accent-end:${end}`,
    `--neu-gradient:${gradient}`, // decorative: progress, brand mark, active rings
    `--neu-glow-1:${mix(p.bg, accent, 0.22)}`, // soft background blobs
    `--neu-glow-2:${mix(p.bg, end, 0.2)}`,
  ].join(";");
}

/** CSS for <style id="recaply-theme">. Mode itself is selected by html[data-theme]. */
export function themeCss(prefs: Pick<ThemePrefs, "accentHex" | "fontScale">): string {
  const accent = isHex(prefs.accentHex) ? prefs.accentHex.toUpperCase() : DEFAULT_PREFS.accentHex;
  const scale = Number.isFinite(prefs.fontScale) ? Math.min(1.5, Math.max(0.85, prefs.fontScale)) : 1;
  const light = vars(PALETTES.light, accent);
  const dark = vars(PALETTES.dark, accent);
  return [
    `:root{${light};--font-scale:${scale};color-scheme:light}`,
    `:root[data-theme="DARK"]{${dark};color-scheme:dark}`,
    `@media (prefers-color-scheme: dark){:root[data-theme="SYSTEM"]{${dark};color-scheme:dark}}`,
    // Exports/prints always use the light palette: ink on paper, whatever the screen theme.
    `@media print{:root,:root[data-theme]{${light};color-scheme:light}}`,
  ].join("\n");
}

export const THEME_STYLE_ID = "recaply-theme";

/** Client-side live apply (Settings). */
export function applyTheme(prefs: ThemePrefs) {
  const root = document.documentElement;
  root.dataset.theme = prefs.themeMode;
  root.dataset.comfort = prefs.comfortPreset;
  const el = document.getElementById(THEME_STYLE_ID);
  if (el) el.textContent = themeCss(prefs);
}
