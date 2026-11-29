// Loop 5 self-check: WCAG contrast for every theme token pair, across Light/Dark and many accent hexes.
// Usage: node scripts/check-loop5.ts
import assert from "node:assert/strict";
import { ACCENT_SWATCHES, PALETTES, accentContrast, accentEnd, accentInk, contrast, rotateHue, themeCss } from "../lib/theme.ts";

const AA = 4.5;
for (const [mode, p] of Object.entries(PALETTES)) {
  for (const [fg, bgs] of [["ink", ["bg", "surface"]], ["muted", ["bg", "surface"]], ["danger", ["bg", "surface"]], ["success", ["bg", "surface"]]] as const) {
    for (const bg of bgs) {
      const c = contrast(p[fg], p[bg]);
      assert.ok(c >= AA, `${mode}: ${fg} on ${bg} = ${c.toFixed(2)}`);
    }
  }
  // Neumorphic depth must stay visible: both shadows differ from the base.
  assert.ok(contrast(p.light, p.bg) > 1.05 && contrast(p.dark, p.bg) > 1.3, `${mode}: shadows too faint`);
  console.log(`${mode}: ink/bg ${contrast(p.ink, p.bg).toFixed(2)}, muted/bg ${contrast(p.muted, p.bg).toFixed(2)}, muted/surface ${contrast(p.muted, p.surface).toFixed(2)}`);
}
assert.notEqual(PALETTES.dark.bg, "#000000");

// Accents: curated swatches + extremes + a sweep of the hue wheel at several lightness levels.
const sweep: string[] = [];
for (let h = 0; h < 360; h += 15) {
  for (const l of [0.2, 0.45, 0.7, 0.9]) {
    const a = 0.8 * Math.min(l, 1 - l);
    const f = (n: number) => {
      const k = (n + h / 30) % 12;
      return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    };
    sweep.push(`#${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase());
  }
}
const accents = [...ACCENT_SWATCHES, "#000000", "#FFFFFF", "#FFFF00", "#00FF00", "#808080", ...sweep];
let worstOn = Infinity;
let worstInk = Infinity;
for (const hex of accents) {
  const onAccent = contrast(accentContrast(hex), hex);
  worstOn = Math.min(worstOn, onAccent);
  assert.ok(onAccent >= AA, `button text on ${hex} = ${onAccent.toFixed(2)}`);
  for (const [mode, p] of Object.entries(PALETTES)) {
    const ink = accentInk(hex, p);
    const c = Math.min(contrast(ink, p.bg), contrast(ink, p.surface));
    worstInk = Math.min(worstInk, c);
    assert.ok(c >= AA, `${mode}: accent-ink for ${hex} = ${c.toFixed(2)}`);
  }
}
// Gradient buttons: the same text color (accent-contrast) must pass AA on BOTH stops.
for (const hex of accents) {
  const text = accentContrast(hex);
  assert.ok(contrast(text, hex) >= AA && contrast(text, accentEnd(hex)) >= AA, `gradient text on ${hex}`);
}
assert.equal(rotateHue("#FF0000", 120), "#00FF00");
assert.equal(rotateHue("#808080", 45), "#808080", "greys unchanged");
assert.equal(accentContrast("#7C3AED"), "#FFFFFF", "default accent gets white text");
console.log("gradients: all accents pass on both stops");
console.log(`accents: ${accents.length} tested; worst button text ${worstOn.toFixed(2)}, worst accent-ink ${worstInk.toFixed(2)}`);

// Generated CSS: all three mode selectors, sanitised input.
const css = themeCss({ accentHex: "#ff00aa", fontScale: 1.2 });
assert.match(css, /--neu-accent:#FF00AA/);
assert.match(css, /data-theme="DARK"/);
assert.match(css, /prefers-color-scheme: dark/);
assert.match(css, /--font-scale:1.2/);
assert.match(themeCss({ accentHex: "red;}body{display:none", fontScale: 99 }), /--neu-accent:#7C3AED.*--font-scale:1.5/s, "bad input can't inject CSS");
console.log("theme css: OK");

// Landing glass: worst case is a saturated blob directly behind a 90%-opaque panel.
{
  const { PALETTES: P, accentEnd: end, contrast: c } = await import("../lib/theme.ts");
  const mixHex = (a: string, b: string, t: number) => {
    const n = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    return "#" + n(a).map((v, i) => Math.round(v + (n(b)[i]! - v) * t).toString(16).padStart(2, "0")).join("");
  };
  let worst = Infinity;
  for (const hex of [...ACCENT_SWATCHES, "#000000", "#FFFFFF", "#FFFF00"]) {
    for (const p of Object.values(P)) {
      for (const behind of [hex, end(hex), p.dark, p.light]) {
        const glass = mixHex(p.surface, behind, 0.1);
        worst = Math.min(worst, c(p.ink, glass), c(p.muted, glass));
      }
    }
  }
  assert.ok(worst >= 4.5, `glass text contrast ${worst.toFixed(2)}`);
  console.log(`glass: worst text contrast over any blob ${worst.toFixed(2)} (ink/muted on 90% glass)`);
}
