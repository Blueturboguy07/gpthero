"use client";

// "Report a Bug": the round button and its page (publik-report.js). The page sends to publikhq.com/api/report itself.
// Never give it a pasted text, a title or a file name: errors: false, fixed names of pages, and only the error toasts.
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import "./publik-report.js";
import { getSnapshot } from "@/lib/publik/client";
import { version } from "../../package.json";
import { isStepPage, pageName } from "./page-name";

const seen: string[] = [];
const font = "var(--font-sans)";

if (typeof window !== "undefined") {
  PublikReport.mount({
    target: null,
    app: "GPTHero",
    version,
    platform: "web",
    errors: false,
    pages: () => seen,
    colors: {
      light: { bg: "#ffffff", surface: "#e9e9e9", text: "#3b3a3b", muted: "#727172", line: "#dcdcdc", font },
      dark: { bg: "#111111", surface: "#2c2c2c", text: "#ffffff", muted: "#a5a5a5", line: "#484848", font },
    },
  });
}

/** Remembers the page, for the "Pages" line of a report. */
function visit(path: string) {
  const now = pageName(path);
  if (seen[seen.length - 1] !== now) seen.push(now);
  if (seen.length > 8) seen.shift();
}

// The onboarding step waits for this: the person is signed in, no sign-in or plan frame is open, and nothing loads or scans.
function quiet() {
  const s = getSnapshot();
  return s.state === "claimed" && !s.framing && !document.querySelector('[aria-busy="true"]');
}

/** The button. In a bar it is 32px; `floating` puts it at the top right of the window. `dark`: the bar is black. */
export function BugButton({ floating = false, dark = false, className }: { floating?: boolean; dark?: boolean; className?: string }) {
  const place = useRef<HTMLSpanElement>(null);
  const path = usePathname();
  useEffect(() => visit(path), [path]);
  useEffect(() => PublikReport.mount({ target: floating ? undefined : place.current }), [floating, dark]);
  // One time: "Found a bug? Have an idea?" (only on the pages of the app, never on a landing page or in an editor).
  useEffect(() => (isStepPage(path) ? PublikReport.step({ ready: quiet }) : undefined), [path]);
  return <span ref={place} className={floating ? "hidden" : `no-print flex size-8 shrink-0 ${className ?? ""}`} />;
}
