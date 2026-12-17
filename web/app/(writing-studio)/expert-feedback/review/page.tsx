import type { Metadata } from "next";
import { WritingStudioClient } from "@/components/writing-studio/studio/studio-loader";

export const metadata: Metadata = { title: "Expert review" };

/** /expert-feedback/review[?reviewer=<template id or saved reviewer id>]: the studio on the Review tab. */
export default async function ExpertReviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const reviewerId = pick(sp.reviewer) ?? pick(sp.template);
  return (
    <WritingStudioClient
      initialTab="review"
      tabs={["review", "proofread", "vocab", "scan", "replay"]}
      options={{ reviewerId, autoReview: true }}
      backHref="/expert-feedback"
      backLabel="Back to Expert Feedback"
    />
  );
}
