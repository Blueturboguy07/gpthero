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
  // The sales page is gone (GPTHero sells nothing). Old links land on the contact page.
  async redirects() {
    return [{ source: "/sales", destination: "/contact-us", permanent: false }];
  },
};

export default nextConfig;
