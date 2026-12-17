import type { ReactNode } from "react";

export interface LegalSection { id: string; title: string; body: ReactNode }

/** Long-form legal page: title, date, contents list, numbered sections. */
export function LegalPage({ title, updated, intro, sections }: { title: string; updated: string; intro: string; sections: LegalSection[] }) {
  return (
    <article className="container-page py-16 md:py-24">
      <div className="mx-auto grid max-w-[1000px] gap-10 lg:grid-cols-[220px_1fr]">
        <nav aria-label="Contents" className="hidden lg:block">
          <ul className="sticky top-24 flex flex-col gap-2 text-body-sm">
            {sections.map((s, i) => (<li key={s.id}><a href={`#${s.id}`} className="text-muted hover:text-ink">{i + 1}. {s.title}</a></li>))}
          </ul>
        </nav>
        <div>
          <h1 className="text-[32px] font-semibold leading-10 tracking-[-1px] text-ink md:text-[40px] md:leading-[48px]">{title}</h1>
          <p className="mt-2 text-body-sm text-muted">Last updated {updated}</p>
          <p className="mt-6 text-body-lg text-muted">{intro}</p>
          {sections.map((s, i) => (
            <section key={s.id} id={s.id} className="mt-10 scroll-mt-24">
              <h2 className="text-title-lg text-ink">{i + 1}. {s.title}</h2>
              <div className="mt-3 flex flex-col gap-3 text-body-md text-muted">{s.body}</div>
            </section>
          ))}
        </div>
      </div>
    </article>
  );
}
