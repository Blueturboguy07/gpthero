import type { Metadata } from "next";
import { WritingStudioClient } from "@/components/writing-studio/studio/studio-loader";

export const metadata: Metadata = { title: "Grammar check editor" };

export default function GrammarEditorPage() {
  return <WritingStudioClient initialTab="proofread" options={{ autoProofread: true }} backHref="/grammar-check" backLabel="Back to Grammar Check" />;
}
