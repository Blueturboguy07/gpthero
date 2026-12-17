import type { Metadata } from "next";
import { WritingStudioClient } from "@/components/writing-studio/studio/studio-loader";

export const metadata: Metadata = { title: "AI vocabulary editor" };

export default function AiVocabularyEditorPage() {
  return (
    <WritingStudioClient
      initialTab="vocab"
      tabs={["vocab", "proofread", "scan", "review", "replay"]}
      backHref="/ai-vocabulary"
      backLabel="Back to AI Vocabulary"
    />
  );
}
