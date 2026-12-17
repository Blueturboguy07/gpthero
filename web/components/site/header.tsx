"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, ChevronRight, Menu, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { buttonClass } from "@/components/ui/button";
import { IconTile } from "@/components/ui/icon-tile";
import { BENCH } from "@/lib/site-pages/benchmark";
import { ACCOUNT_LINKS, MENUS, TOP_LINKS, type NavMenu, type NavPromo } from "./nav";
import { NavIcon } from "./nav-icon";
import { GPTHeroMark, Wordmark } from "./wordmark";
import { usePublik } from "@/components/publik/publik-provider";
import { isHostedClient } from "@/lib/publik/client";

/**
 * Site header (ui-spec.md section b): fixed 56px bar, Products and Resources
 * mega menus (hover, click and keyboard), and a full-screen sheet below 1280px.
 */
export function SiteHeader() {
  const [open, setOpen] = useState<NavMenu["key"] | null>(null);
  const [sheet, setSheet] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pathname = usePathname();

  // Close everything on navigation (adjust state during render, no effect).
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(null);
    setSheet(false);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const cancelClose = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  }, []);
  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(null), 120);
  }, [cancelClose]);

  const menu = MENUS.find((m) => m.key === open) || null;
  // Dark pages (the reference /how-it-works) get a black header while no menu is open.
  const dark = pathname === "/how-it-works" && !menu && !sheet;

  if (pathname === "/ai-vision") return <SubBrandHeader />;

  return (
    <>
      <header
        className={cn(
          "fixed inset-x-0 top-0 z-[100] h-14 border-b backdrop-blur-[24px] transition-colors",
          dark ? "border-white/25 bg-black text-white" : "border-divider bg-sand/85",
        )}
        data-tone={dark ? "dark" : "light"}
        onMouseLeave={scheduleClose}
        onMouseEnter={cancelClose}
      >
        <div className="container-page flex h-full items-center justify-between">
          <div className="flex items-center gap-8">
            <Wordmark className={dark ? "text-white!" : undefined} />
            <nav aria-label="Main" className="hidden items-center gap-8 xl:flex">
              {MENUS.map((m) => {
                const active = open === m.key;
                return (
                  <button
                    key={m.key}
                    type="button"
                    aria-expanded={active}
                    aria-controls={`menu-${m.key}`}
                    onMouseEnter={() => {
                      cancelClose();
                      setOpen(m.key);
                    }}
                    onClick={() => setOpen(active ? null : m.key)}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setOpen(m.key);
                        setTimeout(() => document.querySelector<HTMLElement>(`#menu-${m.key} a`)?.focus(), 0);
                      }
                    }}
                    className={cn(
                      "flex items-center gap-2 rounded-sm text-label-md transition-colors duration-150 focus-ring",
                      open && !active ? "text-gray-300" : dark ? "text-white" : "text-ink",
                    )}
                  >
                    {m.label}
                    <ChevronDown
                      className={cn("size-4 transition-transform duration-150", active && "rotate-180")}
                      strokeWidth={1.75}
                      aria-hidden
                    />
                  </button>
                );
              })}
              {TOP_LINKS.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  className={cn(
                    "rounded-sm text-label-md transition-[opacity,color] duration-150 hover:opacity-70 focus-ring",
                    open ? "text-gray-300" : dark ? "text-white" : "text-ink",
                  )}
                  onMouseEnter={scheduleClose}
                >
                  {l.label}
                </Link>
              ))}
            </nav>
          </div>

          <div className="hidden items-center gap-4 xl:flex" onMouseEnter={scheduleClose}>
            <Link href={ACCOUNT_LINKS.contactSales.href} className={buttonClass("ghost", "sm", dark ? "text-white! hover:bg-white/10!" : undefined)}>
              {ACCOUNT_LINKS.contactSales.label}
            </Link>
            <Link
              href={ACCOUNT_LINKS.audience.href}
              className={buttonClass("outline-green", "sm", dark ? "border-white/80! bg-transparent! text-white!" : undefined)}
            >
              {ACCOUNT_LINKS.audience.label}
            </Link>
            <AppButton className={buttonClass("dark", "sm", dark ? "bg-white! text-ink!" : undefined)} />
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

        {menu ? (
          <div className="container-page absolute inset-x-0 top-14 hidden xl:block" onMouseEnter={cancelClose}>
            <MegaPanel menu={menu} />
          </div>
        ) : null}
      </header>

      {menu ? (
        <div
          className="pointer-events-none fixed inset-x-0 bottom-0 top-14 z-[98] hidden bg-black/20 backdrop-blur-sm animate-overlay-in xl:block"
          aria-hidden
        />
      ) : null}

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
            <span className="text-[20px] font-semibold tracking-[-0.4px] text-ink">AI Vision</span>
            <span className="text-[14px] text-muted">by GPTHero</span>
          </Link>
          <div className="flex items-center gap-2">
            <Link href="/" className="hidden h-9 items-center rounded-full px-4 text-[14px] text-ink hover:bg-black/5 sm:inline-flex">
              GPTHero home
            </Link>
            <Link href="/dashboard" className="inline-flex h-9 items-center rounded-full bg-blue-500 px-4 text-[14px] font-medium text-white hover:bg-blue-600">
              Scan a text
            </Link>
          </div>
        </div>
      </div>
    </header>
  );
}

function MegaPanel({ menu }: { menu: NavMenu }) {
  return (
    <div
      id={`menu-${menu.key}`}
      className="flex overflow-hidden rounded-b-2xl bg-white shadow-depth4 animate-overlay-in"
      role="menu"
      aria-label={menu.label}
    >
      <div className="grid min-w-0 flex-1 grid-cols-2 content-start gap-x-10 gap-y-8 p-6">
        {menu.groups.map((g) => (
          <div key={g.label} className="flex flex-col gap-2">
            <p className="text-eyebrow uppercase text-muted">{g.label}</p>
            <div className="flex flex-col">
              {g.items.map((it) => (
                <Link
                  key={it.title}
                  href={it.href}
                  role="menuitem"
                  className="flex h-[60px] w-full items-center gap-3.5 rounded-[10px] px-3 py-2.5 transition-colors hover:bg-gray-50 focus-ring"
                >
                  <IconTile>
                    <NavIcon name={it.icon} />
                  </IconTile>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-label-md text-ink">{it.title}</span>
                    <span className="truncate text-body-sm text-muted">{(hostedNav() && it.hostedDescription) || it.description}</span>
                  </span>
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>
      <PromoColumn promo={menu.promo} />
    </div>
  );
}

function PromoColumn({ promo }: { promo: NavPromo }) {
  return (
    <div className="w-[300px] shrink-0 bg-sand p-6">
      <p className="mb-4 text-eyebrow uppercase text-muted">{promo.label}</p>
      <div className="overflow-hidden rounded-2xl border border-hairline bg-white">
        {promo.kind === "products" ? (
          <div className="relative flex h-[117px] items-center justify-center overflow-hidden bg-human-500">
            <svg viewBox="0 0 240 117" className="h-full w-full" aria-hidden>
              <circle cx="40" cy="22" r="2" fill="#fff" opacity=".5" />
              <circle cx="205" cy="92" r="2.5" fill="#fff" opacity=".5" />
              <circle cx="190" cy="30" r="1.5" fill="#fff" opacity=".4" />
              <defs>
                <clipPath id="promo-strip">
                  <rect x="-16" y="-46" width="32" height="92" rx="7" />
                </clipPath>
              </defs>
              <g transform="translate(120 58) rotate(-18)">
                <g clipPath="url(#promo-strip)">
                  <rect x="-16" y="-46" width="32" height="92" fill="#fff" />
                  <rect x="-16" y="6" width="32" height="40" fill="#E5B92F" />
                </g>
                <rect x="-9" y="-36" width="18" height="3" rx="1.5" fill="#D1E5DC" />
                <rect x="-9" y="-28" width="12" height="3" rx="1.5" fill="#D1E5DC" />
              </g>
            </svg>
          </div>
        ) : (
          <div className="px-3 pt-3">
            <div className="rounded-t-xl bg-mixed-500 px-3 pt-3">
              <div className="rounded-t-lg bg-white px-4 pb-4 pt-3">
                <div className="flex -space-x-1.5">
                  {["#E4E2F0", "#CCC8E3", "#B0ABD5", "#8F86C6", "#685DAE", "#36305A"].map((c) => (
                    <span key={c} className="size-5 rounded-full ring-2 ring-white" style={{ background: c }} />
                  ))}
                </div>
                <p className="mt-2 text-stat text-ink">{BENCH.auroc}</p>
                <p className="text-body-sm text-muted">AUROC on the open benchmark</p>
              </div>
            </div>
          </div>
        )}
        <div className="p-4">
          <p className="text-title-lg text-ink">{(hostedNav() && promo.hostedTitle) || promo.title}</p>
          <p className="mt-3 text-[14px] leading-5 text-muted">{(hostedNav() && promo.hostedText) || promo.text}</p>
          <Link href={promo.href} className={cn(buttonClass("dark", "sm"), "mt-4 h-8 w-full")}>
            {promo.cta}
          </Link>
        </div>
      </div>
    </div>
  );
}

function MobileSheet({ onClose }: { onClose: () => void }) {
  const [sub, setSub] = useState<NavMenu | null>(null);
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
      {!sub ? (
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
            {MENUS.map((m) => (
              <button key={m.key} type="button" className={row} onClick={() => setSub(m)}>
                {m.label}
                <ChevronRight className="size-5" strokeWidth={1.75} />
              </button>
            ))}
            {TOP_LINKS.map((l) => (
              <Link key={l.href} href={l.href} className={row}>
                {l.label}
              </Link>
            ))}
            <Link href={ACCOUNT_LINKS.contactSales.href} className={cn(row, "border-b-0")}>
              {ACCOUNT_LINKS.contactSales.label}
            </Link>
          </nav>
        </div>
      ) : (
        <div className="flex h-full flex-col overflow-y-auto animate-slide-in">
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-gray-75 px-6">
            <button type="button" onClick={() => setSub(null)} className="flex items-center gap-2 text-[14px] font-medium text-ink focus-ring">
              <ArrowLeft className="size-4" strokeWidth={1.75} /> Back
            </button>
            <button type="button" onClick={onClose} aria-label="Close menu" className="flex size-8 items-center justify-center focus-ring">
              <X className="size-6" strokeWidth={1.5} />
            </button>
          </div>
          <div className="px-4 pb-10 pt-5">
            <p className="text-[20px] font-semibold leading-7 text-ink">{sub.label}</p>
            {sub.groups.map((g) => (
              <div key={g.label} className="mt-5">
                <p className="text-eyebrow uppercase text-muted">{g.label}</p>
                <div className="mt-2 flex flex-col gap-1">
                  {g.items.map((it) => (
                    <Link key={it.title} href={it.href} className="flex items-center gap-3.5 py-2 focus-ring">
                      <IconTile className="border-0 bg-gray-50">
                        <NavIcon name={it.icon} />
                      </IconTile>
                      <span className="flex min-w-0 flex-col">
                        <span className="text-label-md text-ink">{it.title}</span>
                        <span className="text-body-sm text-muted">{(hostedNav() && it.hostedDescription) || it.description}</span>
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** The hosted version (lib/publik/client.ts): some menu texts differ. */
const hostedNav = isHostedClient;

export { GPTHeroMark };
