import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ReportById } from "@/components/writing-studio/replay/report-pages";

export const metadata: Metadata = { title: "Writing Report" };

/**
 * /writing-report?id=<replay id>: the Writing Report of one replay.
 * Without an id the route goes to the /authorship product page, like the reference site.
 * The list of saved replays is at /replay.
 */
export default async function WritingReportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const id = Array.isArray(sp.id) ? sp.id[0] : sp.id;
  if (!id) redirect("/authorship");
  return <ReportById id={id} />;
}
