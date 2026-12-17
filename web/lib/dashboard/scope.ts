// Per-person folder of the dashboard store in the hosted version (server only).
// A route runs the store calls inside dashboardScope.run(scopeFor(userId), ...); server-store.ts reads the scope
// when a store function is called and uses the folder <base>/<scope>. Two people never share a folder.
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";

export const dashboardScope = new AsyncLocalStorage<string>();

/** The folder name of one person: the first 32 hex characters of the SHA-256 of the user ID. */
export function scopeFor(userId: string): string {
  return createHash("sha256").update(userId).digest("hex").slice(0, 32);
}
