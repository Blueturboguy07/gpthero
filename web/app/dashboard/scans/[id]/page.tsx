import { ScanDetail } from "@/components/dashboard/scan-detail";

export default async function ScanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ScanDetail id={id} />;
}
