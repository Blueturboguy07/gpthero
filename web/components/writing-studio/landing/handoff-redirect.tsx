"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { peekHandoff } from "@/lib/writing-studio/draft";

/**
 * The result view links to a landing page (/grammar-check, /expert-feedback) and puts the text in
 * sessionStorage first. When such a hand-off is waiting, go straight to the editor that uses it.
 */
export function HandoffRedirect({ to, from = ["scan"] }: { to: string; from?: string[] }) {
  const router = useRouter();
  useEffect(() => {
    const h = peekHandoff();
    if (h && typeof h.text === "string" && h.text.trim() && from.includes(h.from)) router.replace(to);
  }, [router, to, from]);
  return null;
}
