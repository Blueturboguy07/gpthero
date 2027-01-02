"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "@/lib/dashboard/client";
import { DEFAULT_PROFILE, type Summary } from "@/lib/dashboard/types";

interface Ctx {
  summary: Summary;
  loaded: boolean;
  refresh: () => Promise<void>;
  railOpen: boolean;
  /** the page knows its width now: before it, a phone must not show the open rail */
  ready: boolean;
  setRailOpen: (v: boolean | ((p: boolean) => boolean)) => void;
  docTitle: string;
  setDocTitle: (t: string) => void;
}

const EMPTY: Summary = { wordsUsed: 0, scans: 0, profile: DEFAULT_PROFILE, folders: [] };
const DashCtx = createContext<Ctx | null>(null);

export function useDashboard(): Ctx {
  const c = useContext(DashCtx);
  if (!c) throw new Error("useDashboard needs DashboardProvider");
  return c;
}

export function DashboardProvider({ children, initialRailOpen }: { children: ReactNode; initialRailOpen: boolean }) {
  const [summary, setSummary] = useState<Summary>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [railOpen, setRailOpen] = useState(initialRailOpen);
  const [ready, setReady] = useState(false);
  const [docTitle, setDocTitle] = useState("");

  const refresh = useCallback(async () => {
    try {
      setSummary(await api.summary());
    } catch {
      /* keep the last values */
    }
    setLoaded(true);
  }, []);
  useEffect(() => {
    // Load after the first paint (no synchronous setState in the effect).
    const t = window.setTimeout(() => {
      if (window.innerWidth < 640) setRailOpen(false); // on a phone the open rail covers the page
      setReady(true);
      void refresh();
    }, 0);
    return () => window.clearTimeout(t);
  }, [refresh]);

  const value = useMemo(
    () => ({ summary, loaded, refresh, railOpen, setRailOpen, ready, docTitle, setDocTitle }),
    [summary, loaded, refresh, railOpen, ready, docTitle],
  );
  return <DashCtx.Provider value={value}>{children}</DashCtx.Provider>;
}
