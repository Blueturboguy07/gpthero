import type { Metadata } from "next";
import { AudiencePage } from "@/components/site-pages/audience-page";
import { RECRUITERS } from "@/lib/site-pages/audiences";

export const metadata: Metadata = { title: "For recruiters" };

export default function Page() {
  return <AudiencePage a={RECRUITERS} />;
}
