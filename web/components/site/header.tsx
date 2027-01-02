"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { buttonClass } from "@/components/ui/button";
import { ACCOUNT_LINKS, TOP_LINKS } from "./nav";
import { NavLink } from "./nav-link";
import { GPTHeroMark, Wordmark } from "./wordmark";
import { usePublik } from "@/components/publik/publik-provider";
import { BugButton } from "@/components/report/bug-button";
import { BalanceLink } from "@/components/publik/balance";

/**
 * Site header (ui-spec.md section b): fixed 56px bar with the Humanizer and two outside links (the repo, the creator),
 * and a full-screen sheet below 1280px.
 */
export function SiteHeader() {
  const [sheet, setSheet] = useState(false);
  const pathname = usePathname();

  // Close the sheet on navigation (adjust state during render, no effect).
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setSheet(false);
  }

  // Dark pages (the reference /how-it-works) get a black header while the sheet is closed.
  const dark = pathname === "/how-it-works" && !sheet;

  if (pathname === "/ai-vision") return <SubBrandHeader />;

  return (
    <>
      <header
        className={cn(
          "fixed inset-x-0 top-0 z-[100] h-14 border-b backdrop-blur-[24px] transition-colors",
          dark ? "border-white/25 bg-black text-white" : "border-divider bg-sand/85",
        )}
        data-tone={dark ? "dark" : "light"}
      >
        <div className="container-page flex h-full items-center justify-between">
          <div className="flex items-center gap-8">
            <Wordmark className={dark ? "text-white!" : undefined} />
            <nav aria-label="Main" className="hidden items-center gap-8 xl:flex">
              {TOP_LINKS.map((l) => (
                <NavLink
                  key={l.href}
                  href={l.href}
                  className={cn(
                    "rounded-sm text-label-md transition-[opacity,color] duration-150 hover:opacity-70 focus-ring",
                    dark ? "text-white" : "text-ink",
                  )}
                >
                  {l.label}
                </NavLink>
              ))}
            </nav>
          </div>

          <div className="ml-auto flex items-center xl:ml-0 xl:gap-4">
            <BalanceLink className={cn("max-sm:hidden max-xl:mr-3", dark && "hover:bg-white/15")} />
            <BugButton dark={dark} className="mr-2 xl:mr-0" />
            <div className="hidden items-center gap-4 xl:flex">
              <Link
                href={ACCOUNT_LINKS.audience.href}
                className={buttonClass("outline-green", "sm", dark ? "border-white/80! bg-transparent! text-white!" : undefined)}
              >
                {ACCOUNT_LINKS.audience.label}
              </Link>
              <AppButton className={buttonClass("dark", "sm", dark ? "bg-white! text-ink!" : undefined)} />
            </div>
          </div>

          <button
            type="button"
            className={cn("flex size-10 items-center justify-center rounded-md focus-ring xl:hidden", dark ? "text-white" : "text-ink")}
            aria-label="Open menu"
            aria-expanded={sheet}
            onClick={() => setSheet(true)}
          >
            <Menu className="size-6" strokeWidth={1.5} />
          </button>
        </div>
      </header>

      {sheet ? <MobileSheet onClose={() => setSheet(false)} /> : null}
    </>
  );
}

/**
 * The dark button on the right. Local version: "Open the app" (the dashboard). Hosted version: "Sign in with publik"
 * until the person signed in (the sign-in opens in a frame over the page), then "Open the app".
 */
function AppButton({ className }: { className: string }) {
  const p = usePublik();
  if (p.hosted && p.state !== "claimed") {
    return (
      <button
        type="button"
        className={className}
        data-testid="header-sign-in"
        disabled={p.framing}
        onClick={() => void p.signIn()}
      >
        Sign in with publik
      </button>
    );
  }
  return (
    <Link href={ACCOUNT_LINKS.openApp.href} className={className} data-testid="header-open-app">
      {ACCOUNT_LINKS.openApp.label}
    </Link>
  );
}

/** AI Vision has its own sub-brand header (top strip + bar), like the reference page. 100px tall, fixed. */
function SubBrandHeader() {
  return (
    <header className="fixed inset-x-0 top-0 z-[100]">
      <div className="flex h-9 items-center justify-center bg-sky-75 px-4 text-center text-[13px] text-ink">
        AI Vision scores a small public sample of posts.&nbsp;
        <Link href="/how-it-works" className="font-medium text-blue-500 hover:underline">
          Read how the detector works
        </Link>
      </div>
      <div className="border-b border-gray-75 bg-white/95 backdrop-blur">
        <div className="container-page flex h-16 items-center justify-between">
          <Link href="/ai-vision" className="flex items-center gap-2 rounded-md focus-ring">
            <GPTHeroMark className="size-6" />
            <span className="whitespace-nowrap text-[20px] font-semibold tracking-[-0.4px] text-ink">AI Vision</span>
            <span className="text-[14px] text-muted max-sm:hidden">by GPTHero</span>
          </Link>
          <div className="flex items-center gap-2">
            <BalanceLink className="max-sm:hidden" />
            <BugButton />
            <Link href="/" className="hidden h-9 items-center rounded-full px-4 text-[14px] text-ink hover:bg-black/5 sm:inline-flex">
              GPTHero home
            </Link>
            <Link href="/dashboard" className="inline-flex h-9 items-center whitespace-nowrap rounded-full bg-blue-500 px-4 text-[14px] font-medium text-white hover:bg-blue-600">
              Scan a text
            </Link>
          </div>
        </div>
      </div>
    </header>
  );
}

function MobileSheet({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const row = "flex h-16 w-full items-center justify-between border-b border-gray-75 text-[20px] font-semibold leading-7 text-ink";
  return (
    <div className="fixed inset-0 z-[150] overflow-hidden bg-white animate-overlay-in xl:hidden" role="dialog" aria-modal="true" aria-label="Menu">
      <div className="flex h-full flex-col overflow-y-auto">
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-gray-75 px-6">
          <Wordmark />
          <div className="flex items-center gap-2">
            <AppButton className={buttonClass("green", "sm")} />
            <button type="button" onClick={onClose} aria-label="Close menu" className="ml-2 flex size-8 items-center justify-center focus-ring">
              <X className="size-6" strokeWidth={1.5} />
            </button>
          </div>
        </div>
        <nav className="px-4" aria-label="Main">
          {TOP_LINKS.map((l) => (
            <NavLink key={l.href} href={l.href} className={row}>
              {l.label}
            </NavLink>
          ))}
          <BalanceLink className="mt-4 text-[16px]" />
        </nav>
      </div>
    </div>
  );
}

export { GPTHeroMark };
