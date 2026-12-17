import type { Metadata } from "next";
import { AudiencePage } from "@/components/site-pages/audience-page";
import { STUDENTS } from "@/lib/site-pages/audiences";

export const metadata: Metadata = { title: "For students" };

export default function Page() {
  return <AudiencePage a={STUDENTS} />;
}
