import type { Metadata } from "next";
import { AudiencePage } from "@/components/site-pages/audience-page";
import { EDUCATORS } from "@/lib/site-pages/audiences";
import { IntegrationTiles } from "@/components/site/blocks/integration-tiles";
import { CtaBand } from "@/components/site-pages/kit";
import { REPO_URL } from "@/components/site/nav";

export const metadata: Metadata = { title: "For educators" };

export default function Page() {
  return (
    <>
      <AudiencePage a={EDUCATORS} />
      <IntegrationTiles />
      <CtaBand title="Ready to bring GPTHero to your school?" heading="Run one server for everyone" text="One computer runs the engine. Teachers open the web app from the school network." cta={{ label: "Get the code", href: REPO_URL }} />
    </>
  );
}
