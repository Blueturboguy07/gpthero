import { CheckCircle2 } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { TextLink } from "@/components/ui/text-link";
import { isHosted } from "@/lib/publik/hosted";

const LOCAL_ROWS = [
  { lead: "Runs on your own hardware", text: "the detector, the documents and the results stay on the machine that runs GPTHero." },
  { lead: "No accounts and no tracking", text: "there is no sign-in, no analytics cookie and no outside service in the scan path." },
];
// The hosted version (lib/publik): sign-in and payment go through publik.
const HOSTED_ROWS = [
  { lead: "Open source", text: "a school can run the same detector on its own hardware and keep documents inside its network." },
  { lead: "No tracking", text: "there is no analytics cookie and no advertising. The sign-in and the payment go through publik." },
];
const SHARED_ROWS = [
  { lead: "Open and auditable", text: "the model, the thresholds and the benchmark are public, so your IT team can check every claim." },
];

/** SafeForSchools block (shared): white band, 3 check rows, CTA + link. */
export function SafeForSchools({ title = "Private by design for schools and teams" }: { title?: string }) {
  return (
    <section className="bg-white py-16 md:py-20">
      <div className="container-page flex flex-col items-center">
        <h2 className="max-w-[600px] text-center text-headline text-ink md:text-display">{title}</h2>
        <ul className="mt-8 flex max-w-[560px] flex-col gap-4">
          {[...(isHosted() ? HOSTED_ROWS : LOCAL_ROWS), ...SHARED_ROWS].map((r) => (
            <li key={r.lead} className="flex gap-3 text-body-md text-muted">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 fill-green-500 text-white" strokeWidth={2} aria-hidden />
              <span>
                <span className="font-semibold text-ink">{r.lead}</span> — {r.text}
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-6">
          <ButtonLink href="/contact-us" variant="gradient" size="md">
            Contact us to learn more
          </ButtonLink>
          <TextLink href="/privacy-policy" tone="green">
            Read how GPTHero handles data
          </TextLink>
        </div>
      </div>
    </section>
  );
}
