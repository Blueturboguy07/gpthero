import type { Metadata } from "next";
import { ReplayList } from "@/components/writing-studio/replay/report-pages";

export const metadata: Metadata = { title: "Writing Replay" };

/** /replay: open a replay by link or id, or pick one of the saved replays. */
export default function ReplayIndexPage() {
  return <ReplayList title="Writing Replay" />;
}
