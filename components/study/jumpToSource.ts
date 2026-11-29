import { api } from "@/lib/api-client";

/** Opens a short-lived signed preview of the source file. PDFs jump to the cited page. */
export async function jumpToSource(src: { assetId: string; sourceKind: string; sourceIndex: number }) {
  const tab = window.open("about:blank", "_blank"); // open synchronously so popup blockers allow it
  try {
    const res = await api<{ previewUrl: string | null; kind: string }>(`/api/uploads/${src.assetId}`);
    if (!res.previewUrl) throw new Error("Preview unavailable.");
    if (!tab) return;
    tab.opener = null;
    tab.location.href = res.kind === "PDF" ? `${res.previewUrl}#page=${src.sourceIndex}` : res.previewUrl;
  } catch (err) {
    tab?.close();
    throw err;
  }
}

export const sourceLabel = (s: { sourceKind: string; sourceIndex: number }) =>
  `${s.sourceKind === "SLIDE" ? "Slide" : s.sourceKind === "PAGE" ? "Page" : "Photo"} ${s.sourceIndex}`;
