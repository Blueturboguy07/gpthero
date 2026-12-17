import type { Metadata } from "next";
import { WritingStudioClient } from "@/components/writing-studio/studio/studio-loader";

export const metadata: Metadata = { title: "Write with Writing Replay" };

/** /authorship/write: the studio with the Replay tab open; every change is recorded for the Writing Report. */
export default function AuthorshipWritePage() {
  return (
    <WritingStudioClient
      initialTab="replay"
      tabs={["replay", "scan", "proofread", "vocab", "review"]}
      backHref="/authorship"
      backLabel="Back to Authorship"
    />
  );
}
