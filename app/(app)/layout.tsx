import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthUserId } from "@/lib/auth/session";
import { AppNav } from "@/components/AppNav";
import { Icon } from "@/components/icons";

export default async function AppLayout({ children }: { children: ReactNode }) {
  if (!(await getAuthUserId())) redirect("/login");
  return (
    <div className="shell">
      <aside className="sidebar" aria-label="Main">
        <Link href="/dashboard" className="brand">
          <span className="brand-mark"><Icon name="logo" size={22} /></span> Recaply
        </Link>
        <AppNav />
      </aside>
      <main className="main" id="main">
        {children}
      </main>
    </div>
  );
}
