"use client";

import dynamic from "next/dynamic";

/** Client-only grading page (it reads sessionStorage on start). */
export const GradePapersClient = dynamic(() => import("./grade-papers").then((m) => m.GradePapers), {
  ssr: false,
  loading: () => <div className="min-h-dvh bg-sand" aria-busy="true" aria-label="Loading" />,
});
