import { ScanReport } from "@/components/dashboard/scan-report";

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ScanReport id={id} />;
}
