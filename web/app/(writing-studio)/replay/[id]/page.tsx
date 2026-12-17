import type { Metadata } from "next";
import { ReportById } from "@/components/writing-studio/replay/report-pages";

export const metadata: Metadata = { title: "Shared writing replay" };

/** /replay/<id>: the read-only share view of a Writing Report. */
export default async function SharedReplayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReportById id={id} shared />;
}
