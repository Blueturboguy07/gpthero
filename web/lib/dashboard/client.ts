// Browser client for the dashboard route handlers (/api/dashboard/*).
import { handlePublikError } from "@/lib/publik/client";
import { stopIfSignedOut } from "@/lib/publik/signed-out";
import type { Folder, Profile, ScanListItem, ScanRecord, StoredResult, FeatureKey, Summary, Usage, UsagePeriod } from "./types";

async function call<T>(path: string, init?: { method?: string; json?: unknown }): Promise<T> {
  const method = init?.method ?? (init?.json !== undefined ? "POST" : "GET");
  if (method !== "GET") stopIfSignedOut();
  const res = await fetch(`/api/dashboard/${path}`, {
    method,
    headers: init?.json !== undefined ? { "content-type": "application/json" } : undefined,
    body: init?.json !== undefined ? JSON.stringify(init.json) : undefined,
    cache: "no-store",
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    handlePublikError(res.status, body?.error?.code, body?.error?.message, method !== "GET");
    throw new Error(body?.error?.message || `The dashboard store answered with HTTP ${res.status}.`);
  }
  return body as T;
}

export const api = {
  summary: () => call<Summary>("summary"),
  listScans: async () => (await call<{ scans: ScanListItem[] }>("scans")).scans,
  getScan: async (id: string) => (await call<{ scan: ScanRecord }>(`scans/${id}`)).scan,
  saveScan: async (input: { title: string; text: string; selected: FeatureKey[]; result: StoredResult; folder?: string | null }) =>
    (await call<{ scan: ScanRecord }>("scans", { json: input })).scan,
  rescanScan: async (id: string, input: { text: string; selected: FeatureKey[]; result: StoredResult }) =>
    (await call<{ scan: ScanRecord }>(`scans/${id}`, { method: "PUT", json: input })).scan,
  patchScan: async (id: string, patch: { title?: string; folder?: string | null }) =>
    (await call<{ scan: ScanListItem }>(`scans/${id}`, { method: "PATCH", json: patch })).scan,
  deleteScans: async (ids: string[]) => (await call<{ deleted: number }>("scans/bulk-delete", { json: { ids } })).deleted,
  listFolders: async () => (await call<{ folders: Folder[] }>("folders")).folders,
  createFolder: async (name: string) => (await call<{ folder: Folder }>("folders", { json: { name } })).folder,
  renameFolder: async (id: string, name: string) => (await call<{ folder: Folder }>(`folders/${id}`, { method: "PATCH", json: { name } })).folder,
  deleteFolder: (id: string) => call<{ deleted: boolean }>(`folders/${id}`, { method: "DELETE" }),
  getProfile: async () => (await call<{ profile: Profile }>("profile")).profile,
  saveProfile: async (p: Partial<Profile>) => (await call<{ profile: Profile }>("profile", { method: "PUT", json: p })).profile,
  usage: (period: UsagePeriod, scope: "month" | "all" = "month") => call<Usage>(`usage?period=${period}&scope=${scope}`),
  wipe: () => call<{ deleted: boolean }>("data", { method: "DELETE" }),
};
