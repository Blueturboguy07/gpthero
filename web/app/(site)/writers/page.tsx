import type { Metadata } from "next";
import { AudiencePage } from "@/components/site-pages/audience-page";
import { WRITERS } from "@/lib/site-pages/audiences";

export const metadata: Metadata = { title: "For writers" };

export default function Page() {
  return <AudiencePage a={WRITERS} />;
}
