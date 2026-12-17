import type { Metadata } from "next";
import { GradePapersClient } from "@/components/writing-studio/review/grade-loader";

export const metadata: Metadata = { title: "Grade papers" };

/** /expert-feedback/grade[?reviewer=<id>]: one reviewer, several documents, one table of scores. */
export default async function GradePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const r = Array.isArray(sp.reviewer) ? sp.reviewer[0] : sp.reviewer;
  return <GradePapersClient initialReviewerId={r} />;
}
