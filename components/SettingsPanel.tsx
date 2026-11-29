"use client";

import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "@/components/icons";
import { api } from "@/lib/api-client";
import { ACCENT_SWATCHES, PALETTES, accentContrast, accentInk, applyTheme, contrast, isHex, type ThemePrefs } from "@/lib/theme";

const MODES: { value: ThemePrefs["themeMode"]; label: string; icon: IconName }[] = [
  { value: "LIGHT", label: "Light", icon: "sun" },
  { value: "DARK", label: "Dark", icon: "moon" },
  { value: "SYSTEM", label: "System", icon: "monitor" },
];

export function SettingsPanel({ initial }: { initial: ThemePrefs }) {
  const [prefs, setPrefs] = useState(initial);
  const [hexDraft, setHexDraft] = useState(initial.accentHex);
  const [save, setSave] = useState<{ kind: "idle" | "saving" | "saved" | "error"; text: string }>({ kind: "idle", text: "" });
  const saved = useRef(initial);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Apply instantly, persist after a short pause; roll back the visual change if saving fails.
  function update(patch: Partial<ThemePrefs>) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    applyTheme(next);
    clearTimeout(timer.current);
    setSave({ kind: "saving", text: "Saving…" });
    timer.current = setTimeout(async () => {
      try {
        const { themeMode, accentHex, comfortPreset, fontScale } = next; // API rejects unknown keys
        const res = await api<ThemePrefs>("/api/settings/preferences", { method: "PATCH", body: { themeMode, accentHex, comfortPreset, fontScale } });
        saved.current = { themeMode: res.themeMode, accentHex: res.accentHex, comfortPreset: res.comfortPreset, fontScale: res.fontScale };
        setSave({ kind: "saved", text: "Saved" });
      } catch (err) {
        setPrefs(saved.current);
        setHexDraft(saved.current.accentHex);
        applyTheme(saved.current);
        setSave({ kind: "error", text: (err as Error).message });
      }
    }, 400);
  }
  useEffect(() => () => clearTimeout(timer.current), []);

  const buttonText = accentContrast(prefs.accentHex);
  const ratio = contrast(buttonText, prefs.accentHex);

  return (
    <div className="stack" style={{ gap: 24, maxWidth: 760 }}>
      <section className="card stack" aria-labelledby="mode-h">
        <h2 id="mode-h">Appearance</h2>
        <div role="radiogroup" aria-labelledby="mode-h" className="tabs">
          {MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={prefs.themeMode === m.value}
              aria-selected={prefs.themeMode === m.value}
              className="tab"
              onClick={() => update({ themeMode: m.value })}
            >
              <Icon name={m.icon} /> {m.label}
            </button>
          ))}
        </div>
      </section>

      <section className="card stack" aria-labelledby="accent-h">
        <h2 id="accent-h">Accent color</h2>
        <div role="radiogroup" aria-labelledby="accent-h" className="row">
          {ACCENT_SWATCHES.map((hex) => (
            <button
              key={hex}
              type="button"
              role="radio"
              aria-checked={prefs.accentHex.toUpperCase() === hex}
              aria-label={`Accent ${hex}`}
              className="swatch"
              style={{ ["--swatch" as string]: hex, ["--swatch-ink" as string]: accentContrast(hex) }}
              onClick={() => {
                setHexDraft(hex);
                update({ accentHex: hex });
              }}
            >
              {prefs.accentHex.toUpperCase() === hex && <Icon name="check" size={18} />}
            </button>
          ))}
        </div>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div className="field">
            <label htmlFor="accent-picker">Custom</label>
            <input
              id="accent-picker"
              type="color"
              value={prefs.accentHex.toLowerCase()}
              onChange={(e) => {
                setHexDraft(e.target.value.toUpperCase());
                update({ accentHex: e.target.value.toUpperCase() });
              }}
              className="swatch"
              style={{ padding: 0 }}
            />
          </div>
          <div className="field" style={{ width: 160 }}>
            <label htmlFor="accent-hex">Hex</label>
            <input
              id="accent-hex"
              className="input"
              value={hexDraft}
              maxLength={7}
              spellCheck={false}
              aria-invalid={!isHex(hexDraft)}
              aria-describedby="accent-hex-hint"
              onChange={(e) => {
                const v = e.target.value.trim();
                setHexDraft(v);
                if (isHex(v)) update({ accentHex: v.toUpperCase() });
              }}
            />
          </div>
          <button type="button" className="btn btn-primary">Preview button</button>
        </div>
        <p id="accent-hex-hint" className={isHex(hexDraft) ? "hint" : "hint error"}>
          {isHex(hexDraft)
            ? `Button text is set automatically for readability (${ratio.toFixed(1)}:1). Links use a contrast-safe shade: ${accentInk(prefs.accentHex, PALETTES.light)} light / ${accentInk(prefs.accentHex, PALETTES.dark)} dark.`
            : "Use the format #RRGGBB."}
        </p>
      </section>

      <section className="card stack" aria-labelledby="comfort-h">
        <h2 id="comfort-h">Reading comfort</h2>
        <label className="row spread inset" style={{ padding: "12px 16px", cursor: "pointer" }}>
          <span className="row" style={{ gap: 10 }}>
            <Icon name="leaf" />
            <span>
              <strong>Low-strain mode</strong>
              <br />
              <span className="muted">Larger, airier text and softer shadows everywhere.</span>
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={prefs.comfortPreset === "CALM"}
            onChange={(e) => update({ comfortPreset: e.target.checked ? "CALM" : "STANDARD" })}
            style={{ width: 22, height: 22, accentColor: "var(--neu-accent)" }}
          />
        </label>
        <div className="field">
          <label htmlFor="font-scale">Text size: {Math.round(prefs.fontScale * 100)}%</label>
          <input
            id="font-scale"
            type="range"
            min={0.85}
            max={1.5}
            step={0.05}
            value={prefs.fontScale}
            onChange={(e) => update({ fontScale: Number(e.target.value) })}
            style={{ accentColor: "var(--neu-accent)", minHeight: 44 }}
          />
        </div>
      </section>

      <p aria-live="polite" className={save.kind === "error" ? "error" : save.kind === "saved" ? "success" : "muted"}>
        {save.text}
      </p>
    </div>
  );
}
