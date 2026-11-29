import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getAuthUserId } from "@/lib/auth/session";

export default async function AuthLayout({ children }: { children: ReactNode }) {
  if (await getAuthUserId()) redirect("/dashboard");
  return children;
}
