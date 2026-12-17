import type { Metadata } from "next";
import { IntegrationTiles } from "@/components/site/blocks/integration-tiles";
import { CodeCard, K, S, C } from "@/components/site-pages/kit";
import { ButtonLink } from "@/components/ui/button";
import { ShieldCheck } from "lucide-react";
import { isHosted } from "@/lib/publik/hosted";

export const metadata: Metadata = { title: "Integrations" };

// Only what exists in this build. Canvas, Google Classroom, editors, automations and the
// browser extension are not listed here (see the design notes rows 45, 47 and 48).
const LIST: { name: string; note: string }[] = [
  { name: "HTTP API", note: "Call the engine from any language." },
  { name: "Web app", note: "Scanner, results and history in the browser." },
  { name: "Batch upload", note: "Several files, scanned one by one." },
];

function Divider({ children }: { children: string }) {
  return (
    <div className="container-page py-6"><div className="flex items-center gap-4 text-[12px] font-medium uppercase tracking-[1px] text-muted"><span className="h-px flex-1 bg-line" />{children}<span className="h-px flex-1 bg-line" /></div></div>
  );
}

export default function Page() {
  return (
    <>
      <div className="-mt-6 md:-mt-10"><IntegrationTiles allLink={false} /></div>
      <section className="container-page pb-8">
        <h2 className="text-center text-title-xl text-ink">What works today</h2>
        <ul className="mx-auto mt-6 grid max-w-[1000px] gap-3 sm:grid-cols-3">
          {LIST.map((i) => (
            <li key={i.name} className="rounded-xl border border-line bg-white p-4">
              <div className="flex items-center justify-between gap-2"><h3 className="text-label-md text-ink">{i.name}</h3>
                <span className="rounded-full bg-green-75 px-2 py-0.5 text-label-sm text-green-600">Available</span></div>
              <p className="mt-1 text-body-sm text-muted">{i.note}</p>
            </li>
          ))}
        </ul>
      </section>
      <Divider>For educators</Divider>
      <section className="container-page py-8">
        <div className="mx-auto max-w-[640px] text-center">
          <p className="text-[12px] font-medium uppercase tracking-[1px] text-blue-500">Classes</p>
          <h2 className="mt-2 text-title-xl text-ink md:text-[30px] md:leading-9">Scan the work of a whole class</h2>
          <p className="mt-3 text-body-lg text-muted">Export the submissions from your course tool. Then upload the files in the dashboard: GPTHero scans them one by one and lists each result. You can also call the API from your own script.</p>
          <ButtonLink href="/educators" variant="dark" arrow className="mt-6">For educators</ButtonLink>
        </div>
      </section>
      <Divider>For professionals</Divider>
      <section className="container-page py-8">
        <div className="mx-auto grid max-w-[1000px] items-center gap-10 md:grid-cols-2">
          <div><h2 className="text-title-xl text-ink">API</h2><p className="mt-3 text-body-lg text-muted">Add detection to your own product with one HTTP call. Batches of 20 texts are supported.</p>
            <ButtonLink href="/developers" variant="dark" arrow className="mt-6">Read the API docs</ButtonLink></div>
          <CodeCard label="curl"><C>$ </C>curl -X POST http://127.0.0.1:8787/v1/detect \{"\n"}{"  "}-H <S>{"'Content-Type: application/json'"}</S> \{"\n"}{"  "}-d <S>{"'{"}</S><K>{'"text"'}</K>: <S>{'"..."'}</S><S>{"}'"}</S></CodeCard>
        </div>
      </section>
      <section className="mt-12 bg-[#0d1013] py-14">
        <div className="container-page flex flex-col items-center gap-5 text-center">
          <span className="flex size-14 items-center justify-center rounded-full bg-white/10"><ShieldCheck className="size-7 text-green-200" /></span>
          <h2 className="max-w-[560px] text-headline text-white">{isHosted() ? "The AI scan runs on GPTHero's own detector" : "The AI scan runs on your machine"}</h2>
          <p className="max-w-[520px] text-body-md text-gray-200">{isHosted() ? "A scan goes to GPTHero's detector on its own server, through the publik API. The plagiarism check and the hallucination check also send short search phrases and reference details to public services." : "The engine runs locally and sends no document to an outside service. Only the plagiarism check and the hallucination check send short search phrases and reference details to public services."}</p>
          <ButtonLink href="/privacy-policy" variant="white">Read the privacy policy</ButtonLink>
        </div>
      </section>
    </>
  );
}
