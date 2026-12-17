import type { Metadata } from "next";

export const metadata: Metadata = { title: "Scan result" };

export default function ScanLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex h-dvh flex-col bg-white">{children}</div>;
}
