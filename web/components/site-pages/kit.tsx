import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/cn";
import { ButtonLink } from "@/components/ui/button";

/** Centered page title block used by the simple pages. */
export function PageTitle({ title, lead, className }: { title: ReactNode; lead?: ReactNode; className?: string }) {
  return (
    <div className={cn("container-page pt-16 text-center md:pt-24", className)}>
      <h1 className="text-[28px] font-semibold leading-9 tracking-[-0.8px] text-ink md:text-page-h1">{title}</h1>
      {lead ? <p className="mx-auto mt-4 max-w-[640px] text-body-lg text-muted">{lead}</p> : null}
    </div>
  );
}

export function CheckRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <li className={cn("flex items-start gap-3 text-body-sm text-ink", className)}>
      <span className="mt-px flex size-5 shrink-0 items-center justify-center rounded-full bg-green-75 text-ink">
        <Check className="size-3" strokeWidth={2.5} />
      </span>
      <span>{children}</span>
    </li>
  );
}

/** Dark code card (mono 12px, colored tokens). Lines are [kind, text] pairs. */
export function CodeCard({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <pre
      aria-label={label}
      className={cn("overflow-x-auto rounded-lg bg-gray-700 p-5 font-mono text-[12px] leading-5 text-gray-75 shadow-depth4", className)}
    >
      <code>{children}</code>
    </pre>
  );
}
export const K = ({ children }: { children: ReactNode }) => <span className="text-[#c4a7ff]">{children}</span>;
export const S = ({ children }: { children: ReactNode }) => <span className="text-[#a6e22e]">{children}</span>;
export const C = ({ children }: { children: ReactNode }) => <span className="text-gray-300">{children}</span>;

/** Light-blue CTA band. */
export function CtaBand({ title, heading, text, cta }: { title: ReactNode; heading: string; text: string; cta: { label: string; href: string } }) {
  return (
    <section className="container-page py-8">
      <div className="grid gap-6 rounded-2xl bg-[linear-gradient(90deg,#e6ecfd,#f6f8fe)] p-8 md:grid-cols-2 md:p-12">
        <h2 className="text-headline text-ink">{title}</h2>
        <div>
          <h3 className="text-title-md text-ink">{heading}</h3>
          <p className="mt-2 text-body-md text-muted">{text}</p>
          <ButtonLink href={cta.href} variant="dark" size="sm" className="mt-4">
            {cta.label}
          </ButtonLink>
        </div>
      </div>
    </section>
  );
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="text-[12px] font-medium uppercase leading-4 tracking-[1px] text-blue-500">{children}</p>;
}

/** Simple line illustration panel: soft gradient with an icon, no outside art. */
export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("dot-grid flex min-h-[280px] items-center justify-center rounded-2xl border border-line bg-white p-6", className)}>
      {children}
    </div>
  );
}
