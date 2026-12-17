import { readFile } from "node:fs/promises";
import path from "node:path";

// Serves the Harper grammar checker's WebAssembly binaries (npm harper.js 3.2.0, Apache-2.0) to the
// browser worker. The files stay in node_modules; this route only streams them with the wasm type.
// Harper's loader picks the glue code from the file name, so the URL keeps the original names.

const FILES = new Set(["harper_wasm_slim_bg.wasm", "harper_wasm_bg.wasm"]);
const cache = new Map<string, Promise<Buffer>>();

function load(name: string): Promise<Buffer> {
  let p = cache.get(name);
  if (!p) {
    p = readFile(path.join(process.cwd(), "node_modules", "harper.js", "dist", name));
    p.catch(() => cache.delete(name));
    cache.set(name, p);
  }
  return p;
}

export async function GET(_req: Request, ctx: { params: Promise<{ file: string }> }) {
  const { file } = await ctx.params;
  if (!FILES.has(file)) return Response.json({ error: { code: "not_found", message: "Unknown file." } }, { status: 404 });
  try {
    const buf = await load(file);
    return new Response(new Uint8Array(buf), {
      headers: {
        "content-type": "application/wasm",
        "cache-control": "public, max-age=604800, immutable",
        "content-length": String(buf.length),
      },
    });
  } catch {
    return Response.json({ error: { code: "harper_missing", message: "The Harper binary is not installed (npm harper.js)." } }, { status: 500 });
  }
}
