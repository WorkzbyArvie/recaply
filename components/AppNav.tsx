"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";
import { api } from "@/lib/api-client";

const LINKS: { href: string; label: string; icon: IconName }[] = [
  { href: "/dashboard", label: "Dashboard", icon: "home" },
  { href: "/settings", label: "Settings", icon: "settings" },
];

export function AppNav() {
  const path = usePathname();
  const router = useRouter();
  async function logout() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    router.replace("/login");
    router.refresh();
  }
  return (
    <nav className="stack" style={{ gap: 8 }}>
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className="nav-link" aria-current={path.startsWith(l.href) ? "page" : undefined}>
          <Icon name={l.icon} /> {l.label}
        </Link>
      ))}
      <button type="button" className="nav-link btn-ghost btn" onClick={logout} style={{ justifyContent: "flex-start" }}>
        <Icon name="logout" /> Log out
      </button>
    </nav>
  );
}
