import type { ReactNode } from "react";
import { ComingSoon } from "@/components/ui/coming-soon";
import { ButtonLink } from "@/components/ui/button";

/**
 * Placeholder for a route that a package agent has not built yet.
 * It is clearly marked (data-placeholder) and says what the page will hold.
 */
export function PagePlaceholder({
  title,
  lead,
  planned,
  owner,
  children,
}: {
  title: string;
  lead: string;
  planned: string[];
  owner: string;
  children?: ReactNode;
}) {
  return (
    <section className="container-page py-16 md:py-24" data-placeholder={owner}>
      <div className="mx-auto max-w-[760px] text-center">
        <h1 className="text-[32px] font-semibold leading-10 tracking-[-1px] text-ink md:text-page-h1">{title}</h1>
        <p className="mx-auto mt-4 max-w-[600px] text-body-lg text-muted">{lead}</p>
      </div>
      <div className="mx-auto mt-10 max-w-[760px]">
        <ComingSoon title="This page is being built">
          <p>Planned content:</p>
          <ul className="mt-2 list-inside list-disc text-left">
            {planned.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </ComingSoon>
        {children}
        <div className="mt-8 flex justify-center">
          <ButtonLink href="/" variant="dark" size="md" arrow>
            Try the AI detector
          </ButtonLink>
        </div>
      </div>
    </section>
  );
}
