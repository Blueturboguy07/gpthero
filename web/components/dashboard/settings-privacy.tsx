"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { ConsentCard, WhatIsStoredTable } from "@/components/scan/consent-card";
import {
  deleteMine,
  myCounts,
  noteConsentFromSettings,
  setConsent,
  setQuestionsOn,
  useConsent,
  useLabelPrefs,
  type StoredCounts,
} from "@/lib/scan/labels";
import { useHosted } from "@/components/publik/publik-provider";
import { signOut } from "@/lib/publik/client";
import { clearRuns } from "@/lib/scan/humanizer-run";
import { clearScan } from "@/lib/scan/store";
import { clearChecks } from "@/lib/source-check/store";
import { SectionTitle, SettingsCard } from "./settings-shell";

/** "1 scan", "2 scans" */
function count(n: number | undefined, word: string): string {
  const k = n ?? 0;
  return `${k} ${k === 1 ? word : `${word}s`}`;
}

/** Settings > Privacy. The hosted version has no training store, so it shows the facts of the hosted version instead. */
export function PrivacySettings() {
  return useHosted() ? <HostedPrivacySettings /> : <LocalPrivacySettings />;
}

function HostedPrivacySettings() {
  const [busy, setBusy] = useState(false);
  const prefs = useLabelPrefs();
  return (
    <div data-testid="privacy-settings">
      <SectionTitle>Privacy</SectionTitle>
      <SettingsCard className="p-5">
        <div className="space-y-2 text-[13px] leading-5 text-muted">
          <p>The hosted version of GPTHero has no training store. It keeps no labels and no texts to train a model, except a result that you choose to share (&quot;Yes, share it&quot; after a scan).</p>
          <p>Each scan sends its text to GPTHero&apos;s detector on its own server, through the publik API. publik handles the sign-in and the payment.</p>
          <p>Scan history in the hosted version is temporary. The server can delete it at any time.</p>
        </div>
        <div className="my-5 h-px bg-gray-100" />
        <SwitchRow label="Ask me who wrote my texts" checked={!prefs.asksOff} onToggle={() => setQuestionsOn(prefs.asksOff)}>
          <p>A question for your first 3 texts, then for every 5th text. It shows a few seconds after the result of an AI scan. Your answer does not change the result.</p>
          <p>After your answer, GPTHero also asks if you want to share the result in its public dataset. Off: neither question shows.</p>
        </SwitchRow>
        <div className="mt-5">
          <Button
            variant="white"
            size="sm"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              // The next person in this tab must not see the scanned texts and their rewrites.
              clearRuns();
              clearScan();
              clearChecks();
              await signOut();
              setBusy(false);
            }}
          >
            Sign out of publik
          </Button>
        </div>
      </SettingsCard>
    </div>
  );
}

/** F6 of the design notes section 4.6: Settings > Privacy (training store switches, counts, delete). */
function LocalPrivacySettings() {
  const consent = useConsent();
  const prefs = useLabelPrefs();
  const [askConsent, setAskConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [counts, setCounts] = useState<StoredCounts | null>(null);
  const [showStored, setShowStored] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const deleteBtnRef = useRef<HTMLButtonElement>(null);
  const confirmId = useId();
  const train = consent.scope === "train";
  const ready = consent.status === "ready";

  useEffect(() => {
    if (confirmDelete) cancelRef.current?.focus();
  }, [confirmDelete]);

  const loadCounts = async () => {
    try {
      setCounts(await myCounts());
    } catch {
      setCounts(null);
      setStatus({ kind: "error", text: "The training store did not answer. Make sure the engine runs, then try again." });
    }
  };

  const choose = async (scope: "train" | "declined") => {
    setBusy(true);
    setStatus(null);
    try {
      const r = await setConsent(scope);
      noteConsentFromSettings();
      setAskConsent(false);
      if (scope === "declined")
        setStatus({
          kind: "ok",
          text: r.textsDeleted
            ? `The switch is off. GPTHero deleted ${r.textsDeleted} kept ${r.textsDeleted === 1 ? "text" : "texts"}.`
            : "The switch is off. GPTHero keeps no texts.",
        });
      else setStatus({ kind: "ok", text: "The switch is on. GPTHero keeps the texts that you label from now on." });
      if (showStored) await loadCounts();
    } catch {
      setStatus({ kind: "error", text: "The training store did not answer. Your choice was not saved." });
    } finally {
      setBusy(false);
    }
  };

  const doDelete = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const r = await deleteMine();
      const n = r.deleted || {};
      setStatus({
        kind: "ok",
        text: `Deleted: ${count(n.scans, "scan")}, ${count(n.answers, "answer")}, ${count(n.ratings, "rating")} and ${count(n.texts, "text")}.`,
      });
      setConfirmDelete(false);
      requestAnimationFrame(() => deleteBtnRef.current?.focus());
      if (showStored) await loadCounts();
    } catch {
      setStatus({ kind: "error", text: "The training store did not answer. Nothing was deleted." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="privacy-settings">
      <SectionTitle>Training store</SectionTitle>
      <SettingsCard className="p-5">
        {consent.status === "error" ? (
          <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-[13px] leading-5 text-ink">
            The training store did not answer. Start the engine with engine/run.sh, then reload this page.
          </p>
        ) : null}
        <SwitchRow
          label="Keep texts that I label to train GPTHero"
          checked={train}
          disabled={busy || !ready}
          onToggle={() => {
            setStatus(null);
            if (train) void choose("declined");
            else setAskConsent(true);
          }}
        >
          <p>Off: GPTHero keeps only your answers, the result and a fingerprint of the text. Off also deletes texts that it kept.</p>
          <p>On: GPTHero also keeps the text of each scan that you label.</p>
          <p>Everything stays on this computer, except a result that you choose to share (&quot;Yes, share it&quot; after a scan).</p>
        </SwitchRow>
        {askConsent ? (
          <ConsentCard
            variant="settings"
            busy={busy}
            className="mt-4"
            onChoice={(c) => {
              if (c === "train") void choose("train");
              else {
                setAskConsent(false);
                if (!consent.scope) void choose("declined");
              }
            }}
          />
        ) : null}

        <div className="my-5 h-px bg-gray-100" />

        <SwitchRow label="Ask me who wrote my texts" checked={!prefs.asksOff} onToggle={() => setQuestionsOn(prefs.asksOff)}>
          <p>A question for your first 3 texts, then for every 5th text. It shows a few seconds after the result of an AI scan. Your answer does not change the result.</p>
          <p>After your answer, GPTHero also asks if you want to share the result in its public dataset. Off: neither question shows.</p>
        </SwitchRow>

        <div className="mt-6 flex flex-wrap gap-2">
          <Button
            variant="white"
            size="sm"
            aria-expanded={showStored}
            onClick={() => {
              setShowStored(true);
              void loadCounts();
            }}
          >
            See what is stored
          </Button>
          <Button ref={deleteBtnRef} variant="white" size="sm" className="text-red-500" disabled={busy} onClick={() => setConfirmDelete(true)}>
            Delete all my labels and texts
          </Button>
        </div>

        {confirmDelete ? (
          <div role="alertdialog" aria-labelledby={confirmId} className="mt-4 rounded-lg bg-red-50 px-4 py-3">
            <p id={confirmId} className="text-[14px] leading-5 text-ink">
              Delete all your labels and texts? GPTHero removes them from the training store now. A model that is already trained keeps what it learned until the next training run.
            </p>
            <div className="mt-3 flex gap-2">
              <Button variant="small-outline" className="text-red-500 ring-red-200" disabled={busy} onClick={() => void doDelete()}>
                Delete
              </Button>
              <Button
                ref={cancelRef}
                variant="small-outline"
                onClick={() => {
                  setConfirmDelete(false);
                  requestAnimationFrame(() => deleteBtnRef.current?.focus());
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : null}

        {status ? (
          <p role={status.kind === "error" ? "alert" : "status"} className={cn("mt-4 text-[13px] leading-5", status.kind === "error" ? "text-red-500" : "text-ink")}>
            {status.text}
          </p>
        ) : null}

        {showStored ? (
          <div className="mt-6" data-testid="stored-now">
            <h3 className="text-[14px] font-semibold text-ink">What is stored</h3>
            <p className="mt-1 text-[13px] leading-5 text-muted">
              {counts
                ? `Stored now for this browser: ${count(counts.scans, "scan")}, ${count(counts.answers, "answer")}, ${count(counts.ratings, "rating")}, ${count(counts.texts, "text")}.`
                : "Reading the training store..."}
            </p>
            <WhatIsStoredTable className="mt-3" />
          </div>
        ) : null}
      </SettingsCard>
    </div>
  );
}

function SwitchRow({
  label,
  checked,
  onToggle,
  disabled,
  children,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const lid = useId();
  const did = useId();
  return (
    <div className="flex items-start gap-4">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={lid}
        aria-describedby={children ? did : undefined}
        disabled={disabled}
        onClick={onToggle}
        className={cn(
          "relative mt-0.5 inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors focus-ring disabled:opacity-50",
          checked ? "bg-ink" : "bg-gray-200",
        )}
      >
        <span className={cn("inline-block size-5 rounded-full bg-white shadow-depth1 transition-transform", checked ? "translate-x-[18px]" : "translate-x-0.5")} />
      </button>
      <div className="min-w-0">
        <p id={lid} className="text-[14px] font-medium leading-6 text-ink">
          {label}
        </p>
        {children ? (
          <div id={did} className="mt-1 space-y-1 text-[13px] leading-5 text-muted">
            {children}
          </div>
        ) : null}
      </div>
    </div>
  );
}
