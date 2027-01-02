"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { BadgeCheck, BarChart3, ShieldCheck, UserSquare } from "lucide-react";
import { cn } from "@/lib/cn";
import { HostedText } from "@/components/publik/publik-provider";

const NAV = [
  { href: "/dashboard/settings/account", label: "Account", icon: UserSquare },
  { href: "/dashboard/settings/subscription", label: <HostedText local="Free and open source" hosted="Balance and plan" />, icon: BadgeCheck },
  { href: "/dashboard/settings/usage", label: "Usage", icon: BarChart3 },
  { href: "/dashboard/settings/privacy", label: "Privacy", icon: ShieldCheck },
];

export function SettingsShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  return (
    <div className="px-6 pb-20 pt-8 md:px-[50px]" data-testid="settings-page">
      <h1 className="text-[32px] font-bold leading-10 tracking-[-0.03em] text-ink">Settings</h1>
      <div className="mt-8 flex flex-col gap-8 md:flex-row md:gap-10">
        <nav aria-label="Settings" className="w-full shrink-0 md:w-[208px]">
          <p className="px-3 pb-2 text-[11px] leading-4 text-muted">Personal</p>
          <ul className="flex flex-wrap gap-1 md:flex-col md:flex-nowrap">
            {NAV.map(({ href, label, icon: Icon }) => {
              const on = path === href;
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={on ? "page" : undefined}
                    className={cn("flex h-10 items-center gap-3 rounded-lg px-3 text-[14px] text-ink hover:bg-black/[0.04] focus-ring", on && "bg-black/[0.06] font-medium")}
                  >
                    <Icon className="size-4" strokeWidth={1.75} /> {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="min-w-0 max-w-[772px] flex-1 pt-1">{children}</div>
      </div>
    </div>
  );
}

export function SectionTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cn("mb-3 text-[18px] font-semibold leading-7 text-ink", className)}>{children}</h2>;
}

export function SettingsCard({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("rounded-[20px] border border-gray-100 bg-white/70 p-4", className)}>{children}</section>;
}
