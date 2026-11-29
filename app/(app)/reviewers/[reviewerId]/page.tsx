import { notFound, redirect } from "next/navigation";
import { getAuthUserId } from "@/lib/auth/session";
import { getReviewerDetail } from "@/lib/reviewer/service";
import { isUuid } from "@/lib/uploads";
import { StudyWorkspace } from "@/components/study/StudyWorkspace";

export default async function ReviewerPage({ params }: { params: Promise<{ reviewerId: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) redirect("/login");
  const { reviewerId } = await params;
  const reviewer = isUuid(reviewerId) ? await getReviewerDetail(userId, reviewerId) : null;
  if (!reviewer) notFound();
  return <StudyWorkspace reviewer={reviewer} />;
}
