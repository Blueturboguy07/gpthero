import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { FaqBlock } from "@/components/site/blocks/faq-block";
import { CodeCard, K, S, C } from "@/components/site-pages/kit";
import { ApiTry } from "@/components/site-pages/api-try";
import { EndpointDocs } from "@/components/site-pages/endpoint-docs";
import { Code2, Layers, Workflow } from "lucide-react";
import { isHosted } from "@/lib/publik/hosted";

export const metadata: Metadata = { title: "Developers", description: "The GPTHero engine API: endpoints, a curl sample and limits." };
export const dynamic = "force-dynamic";

const ERRORS = [
  ["400", "invalid_request", "The body is not valid JSON, or an option is out of range."],
  ["413", "text_too_long", "More than 60,000 characters."],
  ["422", "text_too_short", "Fewer than 250 characters or 40 words."],
  ["415", "unsupported_file_type", "Upload is not txt, md, pdf or docx."],
  ["503", "model_unavailable", "The detector could not load."],
];
const FAQ = [
  { q: "Do I need an API key?", a: (isHosted() ? "Yes, for the hosted version: call POST https://publikhq.com/api/v1/detect with a publik key. The open-source engine that you run on your own machine has no key." : "No. The engine runs on your machine and has no key. If you expose it to a network, put your own gateway in front of it.") },
  { q: "What is the text limit?", a: "At least 250 characters and 40 words, at most 60,000 characters per text. The batch endpoint takes 20 texts per call." },
  { q: "How fast is it?", a: "A 300-word text takes about half a second on an Apple M4 Pro laptop after the first scan. 500 words take about one second. The first call also loads the model." },
  { q: "What does the score mean?", a: "document.ai_probability is the calibrated chance of AI text. document.class is human, mixed or ai, and document.confidence is high, moderate or uncertain." },
  { q: "Can I get sentence scores?", a: "Yes. The response lists every sentence with its offsets, probability and a highlight flag. Set options.sentences to false to leave them out." },
  { q: "Which languages work?", a: "The benchmark is English. Other languages return a score, but with no published accuracy." },
  { q: "Can I read the files of a user?", a: "POST /v1/extract returns the text and the offsets of a .txt, .md, .pdf or .docx file up to 15 MB." },
  { q: "How do I call it from JavaScript?", a: "Use fetch with a JSON body to /v1/detect. The browser app uses a same-origin proxy at /api/engine/detect." },
  { q: "Is the engine open source?", a: "Yes. The code is in the engine folder of the repository. The detector weights use the MIT license." },
];

export default function Page() {
  return (
    <>
      <section className="relative overflow-hidden bg-[#0b1530]">
        <div className="pointer-events-none absolute -right-24 -top-40 size-[560px] rounded-full bg-green-200/40 blur-[140px]" />
        <div className="pointer-events-none absolute bottom-[-180px] left-[38%] size-[520px] rounded-full bg-[#6d4bc4]/40 blur-[140px]" />
        <div className="container-page relative py-16 md:py-0">
          <div className="relative mx-auto grid min-h-[560px] max-w-[1088px] content-center items-center gap-10 md:min-h-[650px] lg:grid-cols-2">
            <div className="text-center lg:text-left">
              <p className="text-[16px] font-medium text-gray-100">For developers</p>
              <h1 className="mx-auto mt-3 max-w-[330px] text-[24px] font-bold leading-[30px] text-white sm:max-w-none sm:text-[34px] sm:leading-[42px] md:text-[46px] md:leading-[55px]">Add AI text detection to your own app</h1>
              <p className="mx-auto mt-4 max-w-[480px] text-body-lg text-gray-75 lg:mx-0">One HTTP call returns a verdict, sentence scores and writing statistics. {isHosted() ? "You can also run the open-source engine on your own server." : "The engine runs on your own server."}</p>
              <div className="mt-8 flex flex-wrap justify-center gap-3 lg:justify-start">
                <a href="#endpoints" className="inline-flex h-11 items-center rounded-md px-4 text-button text-white ring-1 ring-inset ring-white/70 hover:bg-white/10">View docs</a>
                <a href="#try" className="inline-flex h-11 items-center rounded-md bg-white px-4 text-button text-ink hover:bg-gray-75">Try it now</a>
              </div>
            </div>
            <CodeCard label="curl sample" className="!bg-[#141414] max-lg:hidden">
              <C>$ </C>curl --request POST{"\n"}
              {"  "}--url http://127.0.0.1:8787/v1/detect{"\n"}
              {"  "}--header <S>{"'Content-Type: application/json'"}</S>{"\n"}
              {"  "}--data <S>{"'{"}</S>{"\n"}
              {"    "}<K>{'"text"'}</K>: <S>{'"Paste 250+ characters here"'}</S>,{"\n"}
              {"    "}<K>{'"options"'}</K>: {"{ "}<K>{'"sentences"'}</K>: true{" }"}{"\n"}
              {"  "}<S>{"}'"}</S>
            </CodeCard>
          </div>
        </div>
      </section>

      <section id="endpoints" className="container-page scroll-mt-24 py-16 md:py-20">
        <h2 className="text-title-xl text-ink">Endpoints</h2>
        <p className="mt-2 max-w-[620px] text-body-md text-muted">Base URL: <code className="font-mono text-[13px]">http://127.0.0.1:8787</code>. Every error has the shape <code className="font-mono text-[13px]">{'{"error": {"code", "message", "details"}}'}</code>. The interactive reference is at <code className="font-mono text-[13px]">/docs</code> on the engine.</p>
        <div className="mt-6"><EndpointDocs /></div>
        <h3 className="mt-10 text-title-md text-ink">Error codes</h3>
        <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full text-left text-body-md"><tbody>
            {ERRORS.map(([h, c, d]) => (<tr key={c} className="border-b border-gray-75 last:border-0"><td className="p-3 font-mono text-[13px]">{h}</td><td className="p-3 font-mono text-[13px] text-ink">{c}</td><td className="p-3 text-muted">{d}</td></tr>))}
          </tbody></table>
        </div>
      </section>

      <section id="try" className="container-page scroll-mt-24 pb-8">
        <div className="grid gap-6 lg:grid-cols-2">
          <ApiTry />
          <CodeCard label="response sample">
{`{
  "document": {
    "ai_probability": 0.9950,
    "class": "ai",
    "confidence": "high",
    "result_message": "This text is very likely AI generated."
  },
  "sentences": [ { "text": "...", "start": 0, "end": 169,
                   "ai_probability": 0.97, "highlight": true } ],
  "paragraphs": [ ... ],
  "stats": { "words": 283, "burstiness": 0.268, ... },
  "meta": { "seconds": 0.519 }
}`}
          </CodeCard>
        </div>
      </section>

      <section className="container-page py-12">
        <h2 className="text-title-xl text-ink">Build with GPTHero</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {[
            { i: Code2, t: "Editors and plugins", d: "Score a draft while a person writes, and highlight the sentences that look generated." },
            { i: Layers, t: "Review queues", d: "Send essays or applications in batches of 20 and sort the queue by AI probability." },
            { i: Workflow, t: "Automations", d: "Call the endpoint from a script, a CI job or a workflow tool and store the verdict with the file." },
          ].map((c) => (
            <div key={c.t} className="rounded-2xl border border-line bg-white p-5">
              <c.i className="size-6 text-blue-400" strokeWidth={1.5} />
              <h3 className="mt-3 text-title-md text-ink">{c.t}</h3>
              <p className="mt-1 text-body-md text-muted">{c.d}</p>
              <ButtonLink href="/integrations" variant="small-outline" className="mt-4">See integrations</ButtonLink>
            </div>
          ))}
        </div>
      </section>
      <FaqBlock title="Developer FAQ" lead="Limits, scores and set-up for the engine API." items={FAQ} big={false} />
    </>
  );
}
