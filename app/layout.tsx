import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { getAuthUserId } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { DEFAULT_PREFS, THEME_STYLE_ID, themeCss, type ThemePrefs } from "@/lib/theme";
import "./globals.css";
import "./landing.css";

const sans = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const metadata: Metadata = { title: { default: "Recaply", template: "%s · Recaply" }, description: "Turn your study materials into reviewers." };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

async function loadPrefs(): Promise<ThemePrefs> {
  const userId = await getAuthUserId();
  if (!userId) return DEFAULT_PREFS;
  const p = await db.userPreference.findUnique({ where: { userId } });
  return p ? { themeMode: p.themeMode, accentHex: p.accentHex, comfortPreset: p.comfortPreset, fontScale: p.fontScale.toNumber() } : DEFAULT_PREFS;
}

// Theme is rendered on the server from saved preferences, so there's no flash of the wrong theme.
export default async function RootLayout({ children }: { children: ReactNode }) {
  const prefs = await loadPrefs();
  return (
    <html lang="en" data-theme={prefs.themeMode} data-comfort={prefs.comfortPreset} className={sans.variable}>
      <head>
        <style id={THEME_STYLE_ID} dangerouslySetInnerHTML={{ __html: themeCss(prefs) }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
