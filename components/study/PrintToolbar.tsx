"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Icon } from "@/components/icons";

/** Screen-only toolbar for the export page; ?auto=1 opens the print dialog straight away. */
export function PrintToolbar({ reviewerId }: { reviewerId: string }) {
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("auto") === "1") {
      const t = setTimeout(() => window.print(), 400); // let fonts settle first
      return () => clearTimeout(t);
    }
  }, []);
  return (
    <div className="print-toolbar glass-pill row spread">
      <Link href={`/reviewers/${reviewerId}`} className="btn btn-ghost back-link">
        <Icon name="up" size={18} style={{ rotate: "-90deg" }} /> Back to reviewer
      </Link>
      <span className="hint">Choose “Save as PDF” as the printer to download a file.</span>
      <button type="button" className="btn btn-primary" onClick={() => window.print()}>
        <Icon name="upload" size={18} style={{ rotate: "180deg" }} /> Save as PDF
      </button>
    </div>
  );
}
