import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getAuthUserId } from "@/lib/auth/session";
import { Uploader } from "@/components/Uploader";
import { FileLibrary, type LibraryAsset } from "@/components/FileLibrary";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const userId = await getAuthUserId();
  if (!userId) redirect("/login");

  const [reviewers, assets] = await Promise.all([
    db.reviewer.findMany({
      where: { userId },
      orderBy: { updatedAt: "desc" },
      select: { id: true, title: true, subject: true, status: true, updatedAt: true, _count: { select: { sections: true, studyItems: true } } },
    }),
    db.uploadedAsset.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, kind: true, originalName: true, status: true, batchId: true, createdAt: true, job: { select: { status: true, errorMessage: true } } },
    }),
  ]);
  const library: LibraryAsset[] = assets.map((a) => ({
    id: a.id,
    kind: a.kind,
    name: a.originalName,
    batchId: a.batchId,
    state: a.job?.status ?? (a.status === "UPLOADED" ? "WAITING" : "UPLOADING"),
    error: a.job?.errorMessage ?? null,
  }));

  return (
    <div className="stack" style={{ gap: 32 }}>
      <header>
        <h1>Your reviewers</h1>
        <p className="muted">Upload slides, PDFs, documents or photos of notes, then build a reviewer from them.</p>
      </header>

      <section aria-labelledby="reviewers-h" className="stack">
        <h2 id="reviewers-h" className="sr-only">Reviewers</h2>
        {reviewers.length === 0 ? (
          <div className="panel muted">No reviewers yet. Upload a file below, then select it to create one.</div>
        ) : (
          <ul className="grid list">
            {reviewers.map((r) => (
              <li key={r.id}>
                <Link href={`/reviewers/${r.id}`} className="card stack" style={{ textDecoration: "none", color: "inherit", gap: 6 }}>
                  <h3>{r.title}</h3>
                  <span className="row" style={{ gap: 6 }}>
                    {r.subject && <span className="badge">{r.subject}</span>}
                    {r.status === "GENERATING" && <span className="badge"><span className="pulse-dot" /> Building…</span>}
                    {r.status === "FAILED" && <span className="badge badge-warn">Build failed</span>}
                  </span>
                  <span className="muted">
                    {r._count.sections} sections · {r._count.studyItems} study items
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Uploader />
      <FileLibrary initial={library} />
    </div>
  );
}
