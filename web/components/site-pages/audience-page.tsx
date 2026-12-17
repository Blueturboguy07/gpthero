import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { FaqBlock } from "@/components/site/blocks/faq-block";
import { FeatureRow } from "@/components/site/blocks/feature-row";
import { SafeForSchools } from "@/components/site/blocks/safe-for-schools";
import { TextLink } from "@/components/ui/text-link";
import { LogoStrip } from "@/components/home/logo-strip";
import { Eyebrow } from "./kit";
import { MOCKS, type MockKey } from "./mocks";
import type { FaqItem } from "@/components/ui/accordion";

export interface Audience {
  eyebrow: string;
  title: string;
  lead: string;
  cta: { label: string; href: string };
  second?: { label: string; href: string };
  hero: ReactNode;
  stats?: { n: string; l: string }[];
  letter?: { title: string; paras: string[]; sign: string };
  rows: { title: string; text: string; cta: { label: string; href: string }; mock: MockKey }[];
  scenariosTitle: string;
  scenarios: { title: string; text: string }[];
  faqTitle: string;
  faq: FaqItem[];
  schools?: boolean;
}

/** Audience template: hero, stats, letter, feature rows, scenarios, FAQ. */
export function AudiencePage({ a }: { a: Audience }) {
  // Educators (the page with stats) keep the text on the left and a large title, like the reference.
  const edu = !!a.stats;
  return (
    <>
      <section className="relative overflow-hidden bg-[linear-gradient(180deg,#e6ecfd_0%,#f6f5f1_100%)]">
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-40 size-[520px] rounded-full bg-[#9cc3f5]/50 blur-[120px]" />
        <div
          className={
            edu
              ? "container-page relative grid items-center gap-10 py-14 md:py-20 lg:grid-cols-[minmax(0,560px)_minmax(0,500px)] lg:justify-between lg:px-[120px]"
              : "container-page relative grid items-center gap-10 py-14 md:pb-24 md:pt-[120px] lg:grid-cols-[minmax(0,460px)_minmax(0,600px)] lg:justify-center lg:gap-[100px]"
          }
        >
          <div className={edu ? "order-2 flex justify-center" : "order-1 flex justify-center lg:justify-end"}>{a.hero}</div>
          <div className={edu ? "order-1 max-w-[560px]" : "order-2 mx-auto max-w-[600px] text-center lg:mx-0 lg:text-left"}>
            <Eyebrow>{a.eyebrow}</Eyebrow>
            <h1
              className={
                edu
                  ? "mt-3 text-[34px] font-semibold leading-[40px] tracking-[-1px] text-ink md:text-[48px] md:leading-[52px]"
                  : "mt-3 text-[28px] font-bold leading-9 tracking-[-0.4px] text-strong md:text-[30px] md:leading-9"
              }
            >
              {a.title}
            </h1>
            <p className="mt-4 text-[16px] leading-6 text-muted">{a.lead}</p>
            <div className={edu ? "mt-6 flex flex-wrap items-center gap-4" : "mt-6 flex flex-wrap items-center justify-center gap-4 lg:justify-start"}>
              <ButtonLink href={a.cta.href} variant="dark" size="md" className="rounded-md! bg-black!">{a.cta.label}</ButtonLink>
              {a.second ? <TextLink href={a.second.href}>{a.second.label}</TextLink> : null}
            </div>
          </div>
        </div>
      </section>
      {a.stats ? null : <LogoStrip />}

      {a.stats ? (
        <section className="container-page py-12">
          <dl className="mx-auto grid max-w-[1200px] grid-cols-2 border-y border-line py-6 text-center md:grid-cols-4 md:divide-x md:divide-line">
            {a.stats.map((s) => (
              <div key={s.l} className="flex flex-col-reverse px-4 py-2">
                <dt className="mt-1 text-[11px] uppercase tracking-[0.06em] text-muted">{s.l}</dt>
                <dd className="text-[36px] font-semibold leading-[44px] tracking-[-1.2px] text-ink">{s.n}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}


      {a.letter ? (
        <section className="container-page py-12">
          <div className="mx-auto max-w-[720px]">
            <h2 className="text-title-md text-ink">{a.letter.title}</h2>
            <div className="mt-4 flex flex-col gap-4 text-body-md text-muted">{a.letter.paras.map((p) => <p key={p}>{p}</p>)}</div>
            <p className="mt-4 text-body-md font-medium text-ink">{a.letter.sign}</p>
          </div>
        </section>
      ) : null}

      <section className="container-page">
        {a.rows.map((r, i) => {
          const M = MOCKS[r.mock];
          return <FeatureRow key={r.title} title={r.title} text={r.text} cta={r.cta} reverse={i % 2 === 1} media={<M />} className="border-b border-gray-75 last:border-0" />;
        })}
      </section>

      <section className="bg-blue-50 py-16">
        <div className="container-page">
          <h2 className="mx-auto max-w-[700px] text-center text-headline text-ink md:text-display">{a.scenariosTitle}</h2>
          <p className="mt-2 text-center text-body-sm text-muted">Example scenarios. They are not quotes from real people.</p>
          <ul className="mx-auto mt-8 grid max-w-[1100px] gap-4 md:grid-cols-2 lg:grid-cols-4">
            {a.scenarios.map((s) => (
              <li key={s.title} className="rounded-xl border border-hairline bg-white p-5"><h3 className="text-label-md text-ink">{s.title}</h3><p className="mt-2 text-body-sm text-muted">{s.text}</p></li>
            ))}
          </ul>
        </div>
      </section>

      {a.schools ? <SafeForSchools /> : null}
      <FaqBlock title={a.faqTitle} items={a.faq} lead="Answers for this audience. More in the full FAQ." />
    </>
  );
}
