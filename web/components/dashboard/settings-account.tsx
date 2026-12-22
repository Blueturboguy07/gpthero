"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/dashboard/client";
import { DEFAULT_PROFILE, type Profile } from "@/lib/dashboard/types";
import { useDashboard } from "./context";
import { SectionTitle, SettingsCard } from "./settings-shell";
import { Avatar } from "./topbar";
import { isHostedClient } from "@/lib/publik/client";
import { PUBLIK_URL } from "@/components/site/nav";

// publik's /billing sends a signed-in person to the plan page (Manage billing, Cancel plan)
// and a signed-out person to sign-in first, then to that page.
export const MANAGE_PLAN_URL = `${PUBLIK_URL}/billing?source=gpthero&intent=manage`;

const field = "h-8 w-full rounded-full border border-gray-400 bg-white px-3 text-[13px] text-ink outline-none focus:border-blue-400";

export function AccountSettings() {
  const { toast } = useToast();
  const { refresh } = useDashboard();
  const [saved, setSaved] = useState<Profile>(DEFAULT_PROFILE);
  const [form, setForm] = useState<Profile>(DEFAULT_PROFILE);
  const [ready, setReady] = useState(false);
  const [wipe, setWipe] = useState(false);

  useEffect(() => {
    api.getProfile().then((p) => {
      setSaved(p);
      setForm(p);
      setReady(true);
    });
  }, []);

  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const set = (k: keyof Profile) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const name = [saved.firstName, saved.lastName].filter(Boolean).join(" ") || "Your name";

  const save = async () => {
    try {
      const p = await api.saveProfile(form);
      setSaved(p);
      setForm(p);
      await refresh();
      toast({ kind: "success", message: (isHostedClient() ? "Profile saved." : "Profile saved on this computer.") });
    } catch (e) {
      toast({ kind: "error", message: (e as Error).message });
    }
  };

  const doWipe = async () => {
    try {
      await api.wipe();
      setSaved(DEFAULT_PROFILE);
      setForm(DEFAULT_PROFILE);
      setWipe(false);
      await refresh();
      toast({ kind: "success", message: isHostedClient() ? "All saved data deleted." : "All local data deleted." });
    } catch (e) {
      toast({ kind: "error", message: (e as Error).message });
    }
  };

  return (
    <div data-testid="account-settings">
      <SectionTitle>Your Account</SectionTitle>
      <SettingsCard className="relative flex items-center gap-4 p-4">
        <Avatar className="size-[42px]" />
        <div className="min-w-0">
          <p className="truncate text-[18px] font-semibold leading-6 text-ink" data-testid="account-name">{name}</p>
          <p className="truncate text-[13px] text-muted">Your name is stored in a file on the computer that runs GPTHero.</p>
        </div>
      </SettingsCard>

      <SectionTitle className="mt-10">Edit Profile</SectionTitle>
      <SettingsCard className="p-4">
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (dirty) void save();
          }}
        >
          <label className="block text-[14px] text-ink">
            First Name <span className="text-muted">(Optional)</span>
            <input className={`${field} mt-2`} value={form.firstName} onChange={(e) => set("firstName")(e.target.value)} data-testid="first-name" disabled={!ready} />
          </label>
          <label className="block text-[14px] text-ink">
            Last Name <span className="text-muted">(Optional)</span>
            <input className={`${field} mt-2`} value={form.lastName} onChange={(e) => set("lastName")(e.target.value)} data-testid="last-name" disabled={!ready} />
          </label>
          <div className="sm:col-span-2">
            <button type="submit" disabled={!dirty} data-testid="save-profile" className="h-8 rounded-full bg-gray-500 px-5 text-[13px] font-medium text-gray-50 hover:bg-gray-600 focus-ring disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-muted">
              Save
            </button>
          </div>
        </form>
      </SettingsCard>

      {isHostedClient() ? (
        <>
          <SectionTitle className="mt-10">Plan and billing</SectionTitle>
          <SettingsCard className="flex flex-wrap items-center justify-between gap-4 p-4">
            <p className="max-w-[460px] text-[13px] leading-5 text-muted">Your publik plan pays for GPTHero. You can see, change or cancel your plan on publik.</p>
            <a href={MANAGE_PLAN_URL} target="_blank" rel="noopener noreferrer" data-testid="manage-plan" className="inline-flex h-8 items-center rounded-full px-4 text-[13px] font-medium text-ink ring-1 ring-inset ring-gray-100 hover:bg-gray-50 focus-ring">
              Manage or cancel plan
            </a>
          </SettingsCard>
        </>
      ) : null}

      <SectionTitle className="mt-10">{isHostedClient() ? "Saved data" : "Local data"}</SectionTitle>
      <SettingsCard className="flex flex-wrap items-center justify-between gap-4 p-4">
        <p className="max-w-[460px] text-[13px] leading-5 text-muted">{isHostedClient() ? "Your scans, folders and profile live on GPTHero's server for a while. You can delete all of them. Your publik account stays." : "GPTHero has no account to delete. Your scans, folders and profile live in a file on this computer. You can delete all of them."}</p>
        <button type="button" data-testid="delete-all" onClick={() => setWipe(true)} className="h-8 rounded-full px-4 text-[13px] text-red-500 ring-1 ring-inset ring-red-200 hover:bg-red-50 focus-ring">
          {isHostedClient() ? "Delete all saved data" : "Delete all local data"}
        </button>
      </SettingsCard>

      <Modal open={wipe} onClose={() => setWipe(false)} width={420} labelledBy="wipe-title">
        <div className="p-6">
          <h2 id="wipe-title" className="text-[18px] font-semibold leading-7 text-ink">{isHostedClient() ? "Delete all saved data?" : "Delete all local data?"}</h2>
          <p className="mt-2 text-[14px] leading-5 text-muted">{isHostedClient() ? "GPTHero deletes every saved scan, every folder and your profile from its server. You cannot undo this." : "GPTHero deletes every saved scan, every folder and your profile from this computer. You cannot undo this."}</p>
          <div className="mt-6 flex justify-end gap-3">
            <button type="button" onClick={() => setWipe(false)} className="h-10 rounded-full px-5 text-[14px] font-medium ring-1 ring-inset ring-gray-100 hover:bg-gray-50 focus-ring">Cancel</button>
            <button type="button" data-testid="confirm-delete-all" onClick={() => void doWipe()} className="h-10 rounded-full bg-red-500 px-5 text-[14px] font-medium text-white hover:opacity-90 focus-ring">Delete everything</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
