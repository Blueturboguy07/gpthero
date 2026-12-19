import type { NextConfig } from "next";

// Several dev servers can run from this folder at the same time:
// give each one its own build folder with NEXT_DIST_DIR=.next-<key>.
const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || ".next",
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  // The dev server listens on 127.0.0.1; without this entry Next blocks the dev resources
  // (and hydration) for pages opened at http://127.0.0.1:<port>.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  // The Turbopack disk cache of the dev server grows by hundreds of MB per hour.
  // This Mac has little free disk, so the dev server keeps its cache in memory only.
  experimental: { turbopackFileSystemCacheForDev: false },
  // The grammar checker's WebAssembly files are read from node_modules at run time (see the harper route).
  outputFileTracingIncludes: {
    "/api/writing-studio/harper/[file]": ["./node_modules/harper.js/dist/*.wasm"],
  },
  // GPTHero has no contact, sales or team page. Old links land on publik's bug report form or on publik (the creator).
  // The old detector pages are gone: their links land on the humanizer and on the scan page.
  async redirects() {
    const report = "https://publikhq.com/report?app=gpthero";
    return [
      { source: "/contact-us", destination: report, permanent: false },
      { source: "/sales", destination: report, permanent: false },
      { source: "/team", destination: "https://publikhq.com", permanent: false },
      { source: "/hallucination-detector", destination: "/humanizer", permanent: false },
      { source: "/hallucination-detector/scan", destination: "/scan", permanent: false },
    ];
  },
};

export default nextConfig;
