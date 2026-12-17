"use client";

import Link from "next/link";
import { BookOpen, Code2, Mail } from "lucide-react";
import { FOOTER_COLUMNS } from "./nav";
import { Wordmark } from "./wordmark";
import { isHostedClient } from "@/lib/publik/client";

function FooterColumnBlock({ title, links }: (typeof FOOTER_COLUMNS)[number]) {
  return (
    <div>
      <p className="mb-4 text-[14px] font-medium leading-5 text-ink">{title}</p>
      <ul className="flex flex-col gap-2">
        {links.map((l) => (
          <li key={l.label}>
            <Link href={l.href} className="text-[14px] font-light leading-5 text-ink hover:underline">
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Site footer (ui-spec.md section b). */
export function SiteFooter() {
  const year = 2026;

  // Contact column: the contact form and three icon links (no newsletter and no language list: GPTHero has neither).
  const contact = (
    <div>
      <p className="mb-4 text-[14px] font-medium leading-5 text-ink">Contact</p>
      <Link href="/contact-us" className="text-[14px] font-light leading-5 text-ink hover:underline">
        Contact form
      </Link>
      <div className="mt-6 flex items-center gap-3 text-ink">
        <Link href="/contact-us" aria-label="Contact" className="hover:opacity-70">
          <Mail className="size-5" strokeWidth={1.75} />
        </Link>
        <Link href="/research" aria-label="Research" className="hover:opacity-70">
          <BookOpen className="size-5" strokeWidth={1.75} />
        </Link>
        <Link href="/developers" aria-label="Developers" className="hover:opacity-70">
          <Code2 className="size-5" strokeWidth={1.75} />
        </Link>
      </div>
    </div>
  );

  return (
    <footer className="mt-20 border-t border-divider py-9 md:py-16">
      <div className="container-page">
        {/* Desktop */}
        <div className="hidden xl:flex xl:items-start">
          <div className="w-[230px] shrink-0">
            <Wordmark size="sm" />
            <p className="mt-2 text-[14px] font-light leading-5 text-ink">© {year} GPTHero</p>
            <p className="mt-2 text-[14px] leading-5 text-muted">{isHostedClient() ? "Open source, sign in with publik" : "Open source, runs locally"}</p>
          </div>
          <div className="grid flex-1 grid-cols-[221px_191px_123px_215px_198px] justify-between">
            {FOOTER_COLUMNS.map((c) => (
              <FooterColumnBlock key={c.title} {...c} />
            ))}
            {contact}
          </div>
        </div>

        {/* Mobile and tablet */}
        <div className="flex flex-col gap-10 xl:hidden">
          <div>
            <Wordmark size="sm" />
            <p className="mt-2 text-[14px] leading-5 text-muted">{isHostedClient() ? "Open source, sign in with publik" : "Open source, runs locally"}</p>
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-4">
            {FOOTER_COLUMNS.map((c) => (
              <FooterColumnBlock key={c.title} {...c} />
            ))}
          </div>
          {contact}
          <div className="flex items-center justify-between">
            <span className="text-[14px] font-light text-ink">GPTHero</span>
            <p className="text-[14px] font-light leading-5 text-ink">© {year} GPTHero</p>
          </div>
        </div>
      </div>
    </footer>
  );
}
