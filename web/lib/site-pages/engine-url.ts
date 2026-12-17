export const engineUrl = (path: string) => (process.env.LITMUS_ENGINE_URL || "http://127.0.0.1:8787").replace(/\/+$/, "") + path;

/** Headers for a server-side call to the engine. A hosted engine needs its key; a local engine needs none. */
export const engineHeaders = (): Record<string, string> =>
  process.env.LITMUS_ENGINE_SECRET ? { authorization: `Bearer ${process.env.LITMUS_ENGINE_SECRET}` } : {};
