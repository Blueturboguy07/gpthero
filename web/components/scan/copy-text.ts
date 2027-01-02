"use client";

import { useToast } from "@/components/ui/toast";

/** Copy a text and say if it worked. */
export function useCopyText() {
  const { toast } = useToast();
  return async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ kind: "success", message: "Text copied." });
    } catch {
      toast({ kind: "error", message: "Copy failed. Your browser blocked the clipboard." });
    }
  };
}
