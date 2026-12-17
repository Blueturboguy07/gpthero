import type { Metadata } from "next";
import Link from "next/link";
import { CodeCard } from "@/components/site-pages/kit";
import { FAQ_SECTIONS } from "@/lib/site-pages/faq-data";
import { BUG_REPORT_URL } from "@/components/site/nav";

export const metadata: Metadata = { title: "Frequently asked questions", description: "Short answers about GPTHero, AI detection, accuracy and your data." };

const LINK = "text-blue-500 underline underline-offset-2 hover:text-blue-600";

export default function Page() {
  return (
    <div className="bg-paper">
      <article className="mx-auto max-w-[944px] px-6 pb-24 pt-12 md:pt-[72px]">
        <h1 className="text-[24px] font-bold leading-8 text-strong md:text-[30px] md:leading-10">Answers to the most common questions about GPTHero</h1>
        <p className="mt-6 text-[20px] font-semibold leading-8 text-strong md:mt-8 md:text-[24px] md:leading-9">
          Need more help? Read{" "}
          <Link href="/research" className={LINK}>
            the research
          </Link>{" "}
          or{" "}
          <Link href={BUG_REPORT_URL} className={LINK}>
            report a bug
          </Link>
        </p>
        <div className="mt-12 flex flex-col gap-14">
          {FAQ_SECTIONS.map((s) => (
            <section key={s.id} id={s.id} className="scroll-mt-24">
              <h2 className="text-[26px] font-bold leading-9 tracking-[-0.3px] text-strong md:text-[30px] md:leading-10">{s.q}</h2>
              <div className="mt-6 flex flex-col gap-4 text-[16px] leading-7 text-ink">
                {s.a.map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
                {s.list ? (
                  <ol className="list-decimal pl-6">
                    {s.list.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ol>
                ) : null}
                {s.code ? <CodeCard className="!bg-gray-50 !text-ink !shadow-none ring-1 ring-line">{s.code}</CodeCard> : null}
              </div>
            </section>
          ))}
        </div>
      </article>
    </div>
  );
}
