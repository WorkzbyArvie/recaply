"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { api } from "@/lib/api-client";

type Reserved = { batchId: string | null; uploads: { assetId: string; signedUrl: string }[] };
type TrayPhoto = { key: string; file: File; url: string; rotation: 0 | 90 | 180 | 270 };

const DOC_ACCEPT = ".pptx,.pdf,.docx";
const PHOTO_ACCEPT = ".jpg,.jpeg,.png,.webp,.heic";

/** Same request shape the Supabase SDK sends for signed uploads. */
async function putFile(signedUrl: string, file: File) {
  const body = new FormData();
  body.append("cacheControl", "3600");
  body.append("", file);
  const res = await fetch(signedUrl, { method: "PUT", body, headers: { "x-upsert": "false" } });
  if (!res.ok) throw new Error(`Upload of ${file.name} failed. Please try again.`);
}

export function Uploader() {
  const router = useRouter();
  const [tray, setTray] = useState<TrayPhoto[]>([]);
  const [status, setStatus] = useState<{ kind: "idle" | "busy" | "done" | "error"; text: string }>({ kind: "idle", text: "" });
  const docInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const busy = status.kind === "busy";

  useEffect(() => () => tray.forEach((p) => URL.revokeObjectURL(p.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  async function uploadDocs(files: File[]) {
    if (files.length === 0) return;
    setStatus({ kind: "busy", text: `Uploading ${files.length} file(s)…` });
    try {
      const res = await api<Reserved>("/api/uploads", { body: { files: files.map((f) => ({ name: f.name, sizeBytes: f.size })) } });
      await Promise.all(
        res.uploads.map(async (u, i) => {
          await putFile(u.signedUrl, files[i]!);
          await api(`/api/uploads/${u.assetId}/complete`, { method: "POST" });
        }),
      );
      setStatus({ kind: "done", text: "Uploaded. Extraction has started." });
      router.refresh();
    } catch (err) {
      setStatus({ kind: "error", text: (err as Error).message });
    }
  }

  function addPhotos(files: File[]) {
    setTray((t) => [...t, ...files.map((file) => ({ key: crypto.randomUUID(), file, url: URL.createObjectURL(file), rotation: 0 as const }))]);
  }
  const move = (i: number, d: -1 | 1) =>
    setTray((t) => {
      const next = [...t];
      [next[i], next[i + d]] = [next[i + d]!, next[i]!];
      return next;
    });
  const rotate = (i: number) =>
    setTray((t) => t.map((p, j) => (j === i ? { ...p, rotation: (((p.rotation + 90) % 360) as TrayPhoto["rotation"]) } : p)));
  const remove = (i: number) =>
    setTray((t) => {
      URL.revokeObjectURL(t[i]!.url);
      return t.filter((_, j) => j !== i);
    });

  async function processTray() {
    setStatus({ kind: "busy", text: `Uploading ${tray.length} photo(s)…` });
    try {
      const res = await api<Reserved>("/api/uploads", { body: { batch: true, files: tray.map((p) => ({ name: p.file.name, sizeBytes: p.file.size })) } });
      await Promise.all(
        res.uploads.map(async (u, i) => {
          await putFile(u.signedUrl, tray[i]!.file);
          await api(`/api/uploads/${u.assetId}/complete`, { method: "POST" });
        }),
      );
      await api(`/api/batches/${res.batchId}`, {
        method: "PATCH",
        body: { items: res.uploads.map((u, i) => ({ assetId: u.assetId, rotation: tray[i]!.rotation })) },
      });
      await api(`/api/batches/${res.batchId}/process`, { method: "POST" });
      tray.forEach((p) => URL.revokeObjectURL(p.url));
      setTray([]);
      setStatus({ kind: "done", text: "Photos uploaded. Text recognition has started." });
      router.refresh();
    } catch (err) {
      setStatus({ kind: "error", text: (err as Error).message });
    }
  }

  return (
    <section aria-labelledby="upload-h" className="card stack">
      <h2 id="upload-h">Add study materials</h2>
      <div className="row">
        <button type="button" className="btn btn-primary" onClick={() => docInput.current?.click()} disabled={busy}>
          <Icon name="upload" /> Upload slides, PDF or Word
        </button>
        <button type="button" className="btn" onClick={() => photoInput.current?.click()} disabled={busy}>
          <Icon name="camera" /> Add photos of notes
        </button>
        <input
          ref={docInput}
          type="file"
          accept={DOC_ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            void uploadDocs([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
        <input
          ref={photoInput}
          type="file"
          accept={PHOTO_ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            addPhotos([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
      </div>
      <p className="hint">Up to 25 MB per file, 20 files at a time.</p>

      {tray.length > 0 && (
        <div className="stack">
          <h3>Photo tray: arrange before processing</h3>
          <ol className="photo-tray list" aria-label="Photos in reading order">
            {tray.map((p, i) => (
              <li key={p.key} className="card stack" style={{ padding: 12, gap: 8 }}>
                <div style={{ overflow: "hidden", borderRadius: 10 }}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- local object URL preview */}
                  <img src={p.url} alt={`Photo ${i + 1}: ${p.file.name}`} style={{ transform: `rotate(${p.rotation}deg)` }} />
                </div>
                <span className="muted" style={{ fontSize: "0.85rem" }}>
                  {i + 1}. {p.file.name}
                </span>
                <div className="row" style={{ gap: 6 }}>
                  <button type="button" className="btn icon-btn" onClick={() => move(i, -1)} disabled={i === 0 || busy} aria-label={`Move photo ${i + 1} earlier`}>
                    <Icon name="up" />
                  </button>
                  <button type="button" className="btn icon-btn" onClick={() => move(i, 1)} disabled={i === tray.length - 1 || busy} aria-label={`Move photo ${i + 1} later`}>
                    <Icon name="down" />
                  </button>
                  <button type="button" className="btn icon-btn" onClick={() => rotate(i)} disabled={busy} aria-label={`Rotate photo ${i + 1} (now ${p.rotation}°)`}>
                    <Icon name="rotate" />
                  </button>
                  <button type="button" className="btn icon-btn btn-danger" onClick={() => remove(i)} disabled={busy} aria-label={`Remove photo ${i + 1}`}>
                    <Icon name="x" />
                  </button>
                </div>
              </li>
            ))}
          </ol>
          <div className="row">
            <button type="button" className="btn btn-primary" onClick={processTray} disabled={busy}>
              <Icon name="check" /> Upload & read {tray.length} photo(s)
            </button>
          </div>
        </div>
      )}

      <p aria-live="polite" className={status.kind === "error" ? "error" : status.kind === "done" ? "success" : "muted"}>
        {status.text}
      </p>
    </section>
  );
}
