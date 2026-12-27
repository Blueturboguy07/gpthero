"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/cn";

export interface ToastOptions {
  kind?: "error" | "success" | "info";
  message: ReactNode;
  action?: { label: string; onClick: () => void };
  /** ms; 0 keeps it open */
  duration?: number;
}

interface ToastItem extends ToastOptions {
  id: number;
}

const Ctx = createContext<{ toast: (t: ToastOptions) => void }>({ toast: () => {} });

/** Toasts at the top right (320px, slide in from the right, auto-close 5 s). */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const toast = useCallback((t: ToastOptions) => {
    const id = ++seq.current;
    // The error texts that the app shows go with a bug report (keys, paths and quoted text are taken out).
    if (t.kind === "error" && typeof t.message === "string") globalThis.PublikReport?.note(t.message);
    setItems((s) => [...s.slice(-3), { duration: 5000, kind: "info", ...t, id }]);
  }, []);
  const close = useCallback((id: number) => setItems((s) => s.filter((x) => x.id !== id)), []);
  return (
    <Ctx.Provider value={{ toast }}>
      {children}
      <div className="pointer-events-none fixed right-4 top-[68px] z-[300] flex w-[320px] max-w-[calc(100vw-32px)] flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <ToastCard key={t.id} item={t} onClose={() => close(t.id)} />
        ))}
      </div>
    </Ctx.Provider>
  );
}

function ToastCard({ item, onClose }: { item: ToastItem; onClose: () => void }) {
  useEffect(() => {
    if (!item.duration) return;
    const t = setTimeout(onClose, item.duration);
    return () => clearTimeout(t);
  }, [item.duration, onClose]);
  const Icon = item.kind === "error" ? AlertCircle : item.kind === "success" ? CheckCircle2 : Info;
  return (
    <div
      role={item.kind === "error" ? "alert" : "status"}
      className={cn(
        "pointer-events-auto relative flex min-h-16 items-start gap-3 overflow-hidden rounded-lg px-4 py-3 shadow-depth3 animate-toast-in",
        item.kind === "error" ? "bg-red-50" : "bg-white",
      )}
    >
      <Icon
        className={cn(
          "mt-0.5 size-5 shrink-0",
          item.kind === "error" ? "text-red-500" : item.kind === "success" ? "text-human-500" : "text-blue-400",
        )}
      />
      <div className="min-w-0 flex-1 text-[14px] leading-5 text-ink">
        {item.message}
        {item.action ? (
          <button
            type="button"
            onClick={() => {
              item.action!.onClick();
              onClose();
            }}
            className="mt-1 block font-semibold text-ink underline underline-offset-2 hover:opacity-80"
          >
            {item.action.label}
          </button>
        ) : null}
      </div>
      <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-ink">
        <X className="size-4" />
      </button>
      {item.duration ? (
        <span
          className="absolute bottom-0 left-0 h-[3px] w-full origin-left bg-black/10"
          style={{ animation: `toast-progress ${item.duration}ms linear forwards` }}
        />
      ) : null}
      <style>{`@keyframes toast-progress{from{transform:scaleX(1)}to{transform:scaleX(0)}}`}</style>
    </div>
  );
}

export function useToast() {
  return useContext(Ctx);
}
