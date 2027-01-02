"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { BarChart3, BookOpen, Code2, FolderOpen, HelpCircle, MessageSquare, MoreHorizontal, Plus, Settings, Sparkles, Mail, Wand2 } from "lucide-react";
import { GPTHeroMark } from "@/components/site/wordmark";
import { cn } from "@/lib/cn";
import { toHumanizer } from "@/lib/dashboard/draft";
import { useDashboard } from "./context";
import { BUG_REPORT_URL } from "@/components/site/nav";

function RailItem({ href, label, icon, active, onClick, tid, hint }: { href?: string; label: string; icon: ReactNode; active?: boolean; onClick?: () => void; tid?: string; hint?: string }) {
  const inner = (
    <>
      <span
        className={cn(
          "relative flex size-11 items-center justify-center rounded-[17.6px] transition-colors",
          active ? "bg-sky-100 text-[#3A73B8]" : "text-ink group-hover:bg-black/5",
        )}
      >
        {icon}
      </span>
      <span className={cn("text-[11px] leading-4 group-hover:font-semibold", active ? "font-semibold text-[#3A73B8]" : "text-ink")}>{label}</span>
    </>
  );
  const cls = "group flex w-[72px] flex-col items-center gap-1 pb-2 pt-1 text-center focus-ring rounded-xl";
  return href ? (
    <Link href={href} className={cls} data-testid={tid} aria-current={active ? "page" : undefined} onClick={onClick} title={hint}>
      {inner}
    </Link>
  ) : (
    <button type="button" className={cls} data-testid={tid} onClick={onClick}>
      {inner}
    </button>
  );
}

const MORE: { href: string; label: string; text: string; icon: ReactNode }[] = [
  { href: "/dashboard/settings/usage", label: "Usage", text: "Words and scans this month", icon: <BarChart3 className="size-4" /> },
  { href: "/developers", label: "API", text: "Call the detector from code", icon: <Code2 className="size-4" /> },
  { href: "/how-it-works", label: "How it works", text: "See the detector at work", icon: <BookOpen className="size-4" /> },
  { href: "/faq", label: "Help center", text: "Questions and answers", icon: <HelpCircle className="size-4" /> },
  { href: BUG_REPORT_URL, label: "Report a bug", text: "Opens the bug report form of publik", icon: <Mail className="size-4" /> },
];

export function Sidebar() {
  const path = usePathname();
  const { railOpen, setRailOpen, ready } = useDashboard();
  const [more, setMore] = useState(false);
  const moreRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!more) return;
    const off = (e: MouseEvent) => !moreRef.current?.contains(e.target as Node) && setMore(false);
    document.addEventListener("mousedown", off);
    return () => document.removeEventListener("mousedown", off);
  }, [more]);

  const isNew = path === "/dashboard";
  const isScans = path.startsWith("/dashboard/scans");
  const isSettings = path.startsWith("/dashboard/settings");
  const close = () => typeof window !== "undefined" && window.innerWidth < 640 && setRailOpen(false);

  return (
    <>
      {railOpen && ready && <div className="fixed inset-0 z-30 bg-black/20 sm:hidden" onClick={() => setRailOpen(false)} aria-hidden />}
      <aside
        data-testid="sidebar"
        aria-hidden={!railOpen}
        inert={!railOpen}
        className={cn(
          "z-40 h-svh shrink-0 overflow-hidden bg-white/40 shadow-[inset_-1px_0_0_0_#e9e9e9] transition-[width] duration-300 ease-in-out",
          "max-sm:fixed max-sm:left-0 max-sm:top-0 max-sm:bg-paper sm:sticky sm:top-0",
          railOpen ? cn("w-[72px]", !ready && "max-sm:hidden") : "w-0",
        )}
      >
        <div className="flex h-full w-[72px] flex-col items-center gap-1 overflow-y-auto py-1 scrollbar-none sm:gap-2">
          <Link href="/" aria-label="GPTHero home" className="flex h-16 w-[72px] items-center justify-center">
            <span className="flex rounded-[20px] p-3 transition-colors hover:bg-black/5">
              <GPTHeroMark className="size-8" />
            </span>
          </Link>
          <div className="flex w-[60px] flex-col items-center gap-1 rounded-[32px] bg-sand px-[2px] py-3 sm:gap-2">
            <Link href="/dashboard" data-testid="sidebar-new-scan-button" onClick={close} className="group flex w-[72px] flex-col items-center gap-2 py-2 text-center focus-ring rounded-xl">
              <span className="flex size-8 items-center justify-center rounded-full bg-[linear-gradient(225deg,#70b396,#5984ef,#928ac5)] text-white shadow-depth2 transition-shadow group-hover:shadow-depth3">
                <Plus className="size-4" strokeWidth={2.25} />
              </span>
              <span className={cn("text-[11px] leading-4 text-ink group-hover:font-semibold", isNew && "font-semibold")}>New Scan</span>
            </Link>
            <Link href="/expert-feedback" data-testid="sidebar-custom-scan-button" className="group flex w-[72px] flex-col items-center gap-2 py-2 text-center focus-ring rounded-xl">
              <span className="flex size-8 items-center justify-center rounded-full bg-white/60 text-ink ring-1 ring-inset ring-black/20 transition-colors group-hover:bg-black/5">
                <Sparkles className="size-4" />
              </span>
              <span className="w-min text-[11px] leading-4 text-ink group-hover:font-semibold">Custom Review</span>
            </Link>
          </div>
          <nav aria-label="Navigation sidebar" className="flex w-full flex-1 flex-col">
            <ul className="flex flex-1 flex-col items-center gap-1 sm:gap-2">
              <li>
                <RailItem href="/humanizer" label="Humanizer" tid="sidebar-humanizer" onClick={isNew ? toHumanizer : undefined} icon={<Wand2 className="size-5" strokeWidth={1.75} />} />
              </li>
              <li>
                <RailItem href="/dashboard/scans" label="Scans" icon={<FolderOpen className="size-5" strokeWidth={1.75} />} active={isScans} onClick={close} />
              </li>
              <li className="relative" ref={moreRef}>
                <RailItem label="More" icon={<MoreHorizontal className="size-5" />} onClick={() => setMore((v) => !v)} />
                {more && (
                  <div role="menu" className="fixed left-[76px] z-50 mt-[-64px] w-[260px] rounded-xl border border-line bg-white p-2 shadow-depth4">
                    {MORE.map((m) => (
                      <Link key={m.href} href={m.href} role="menuitem" onClick={() => setMore(false)} className="flex items-start gap-3 rounded-lg px-3 py-2 hover:bg-gray-50">
                        <span className="mt-0.5 text-muted">{m.icon}</span>
                        <span>
                          <span className="block text-[14px] font-medium leading-5 text-ink">{m.label}</span>
                          <span className="block text-[12px] leading-4 text-muted">{m.text}</span>
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </li>
              <li className="sm:mt-auto">
                <RailItem href={BUG_REPORT_URL} label="Report a bug" hint="Opens the bug report form of publik" tid="sidebar-feedback-button" icon={<MessageSquare className="size-5" strokeWidth={1.75} />} />
              </li>
              <li className="sm:mb-4">
                <RailItem href="/dashboard/settings/account" label="Settings" icon={<Settings className="size-5" strokeWidth={1.75} />} active={isSettings} onClick={close} />
              </li>
            </ul>
          </nav>
        </div>
      </aside>
    </>
  );
}
