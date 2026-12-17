import type { Metadata } from "next";
import { AiVisionView } from "@/components/site-interactive/ai-vision-view";
import { loadSummary } from "@/lib/site-interactive/ai-vision";

export const metadata: Metadata = {
  title: "AI Vision",
  description: "How much of the public web is AI-written? A live sample scored by the open GPTHero detector.",
};
export const dynamic = "force-dynamic";

export default async function Page() {
  const data = await loadSummary();
  return <AiVisionView data={data} />;
}
