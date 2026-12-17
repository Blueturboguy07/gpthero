import type { Metadata } from "next";

export const metadata: Metadata = { title: "Plagiarism check result" };

export default function PlagiarismScanLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex h-dvh flex-col bg-white">{children}</div>;
}
