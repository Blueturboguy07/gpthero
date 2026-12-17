"use client";

import dynamic from "next/dynamic";

/** Client-only studio (it reads localStorage and sessionStorage on start). */
export const WritingStudioClient = dynamic(() => import("./studio").then((m) => m.WritingStudio), {
  ssr: false,
  loading: () => (
    <div className="flex h-dvh flex-col bg-white" aria-busy="true" aria-label="Loading the editor">
      <div className="h-16 border-b border-line bg-[#FBFAF8]" />
      <div className="flex flex-1">
        <div className="flex-1 px-10 pt-12">
          <div className="mx-auto max-w-[680px] space-y-3">
            {[90, 100, 95, 70].map((w, i) => (
              <div key={i} className="h-4 rounded bg-gray-50 animate-pulse-soft" style={{ width: `${w}%` }} />
            ))}
          </div>
        </div>
        <div className="hidden w-[440px] border-l border-line lg:block" />
      </div>
    </div>
  ),
});
