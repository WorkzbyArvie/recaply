import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getAuthUserId } from "@/lib/auth/session";
import { SettingsPanel } from "@/components/SettingsPanel";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const userId = await getAuthUserId();
  if (!userId) redirect("/login");
  const p = await db.userPreference.upsert({ where: { userId }, create: { userId }, update: {} });
  return (
    <div className="stack">
      <h1>Settings</h1>
      <SettingsPanel
        initial={{ themeMode: p.themeMode, accentHex: p.accentHex, comfortPreset: p.comfortPreset, fontScale: p.fontScale.toNumber() }}
      />
    </div>
  );
}
