"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Cloud, Cpu, Eye, EyeOff, Laptop, Loader2, XCircle } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { SectionTitle, SettingsCard } from "./settings-shell";

type Backend = "ollama" | "deepseek" | "openai";

type LLMSettings = {
  backend: Backend;
  base_url: string;
  model: string;
  has_api_key: boolean;
  api_key_masked: string;
  status?: {
    ok?: boolean;
    backend?: string;
    url?: string;
    default_model?: string;
    error?: string;
  };
};

type EngineHealth = {
  ok?: boolean;
  model?: {
    loaded?: boolean;
    device?: string | null;
    backend?: string;
    repo?: string;
  };
};

type TestResult =
  | { ok: true; backend: string; model: string; duration_ms: number | null; reply: string }
  | { ok: false; code?: string; error: string };

const DEFAULTS: Record<Backend, { base_url: string; model: string; label: string; desc: string }> = {
  ollama: {
    base_url: "http://127.0.0.1:11434",
    model: "qwen2.5:7b",
    label: "On-device (Ollama)",
    desc: "Runs locally with Ollama. No API key required.",
  },
  deepseek: {
    base_url: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    label: "DeepSeek API",
    desc: "Uses DeepSeek's cloud API (deepseek-chat).",
  },
  openai: {
    base_url: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    label: "OpenAI-compatible API",
    desc: "Any OpenAI-compatible /v1/chat/completions endpoint.",
  },
};

const field =
  "h-9 w-full rounded-full border border-gray-400 bg-white px-3.5 text-[13px] text-ink outline-none focus:border-blue-400 disabled:bg-gray-50 disabled:text-muted";

export function ModelSettings() {
  const { toast } = useToast();
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [showKey, setShowKey] = useState(false);

  const [saved, setSaved] = useState<LLMSettings | null>(null);
  const [backend, setBackend] = useState<Backend>("ollama");
  const [baseUrl, setBaseUrl] = useState(DEFAULTS.ollama.base_url);
  const [model, setModel] = useState(DEFAULTS.ollama.model);
  const [apiKey, setApiKey] = useState("");
  const [health, setHealth] = useState<EngineHealth | null>(null);
  const [testResult, setTestResult] = useState<TestResult | null>(null);

  const applySettings = (data: LLMSettings) => {
    const b: Backend = data.backend === "deepseek" || data.backend === "openai" ? data.backend : "ollama";
    setSaved(data);
    setBackend(b);
    setBaseUrl(data.base_url || DEFAULTS[b].base_url);
    setModel(data.model || DEFAULTS[b].model);
    setApiKey("");
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/engine/llm/settings", { cache: "no-store" }).then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j?.error?.message || `HTTP ${r.status}`);
        return j as LLMSettings;
      }),
      fetch("/api/engine/health", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ])
      .then(([settings, h]) => {
        if (!active) return;
        applySettings(settings);
        setHealth(h);
        setReady(true);
      })
      .catch((e: Error) => {
        if (!active) return;
        setLoadError(e.message);
        setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const selectBackend = (next: Backend) => {
    setBackend(next);
    setBaseUrl(DEFAULTS[next].base_url);
    setModel(DEFAULTS[next].model);
    setTestResult(null);
  };

  const dirty =
    saved !== null &&
    (backend !== saved.backend ||
      baseUrl.trim() !== saved.base_url ||
      model.trim() !== saved.model ||
      apiKey.trim().length > 0);

  const save = async (clearKey = false) => {
    setSaving(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/engine/llm/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          backend,
          base_url: baseUrl.trim(),
          model: model.trim(),
          ...(clearKey ? { clear_api_key: true } : apiKey.trim() ? { api_key: apiKey.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
      applySettings(data as LLMSettings);
      toast({ kind: "success", message: clearKey ? "Saved API key cleared." : "Model settings saved." });
    } catch (e) {
      toast({ kind: "error", message: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const runTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      if (dirty) {
        const saveRes = await fetch("/api/engine/llm/settings", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            backend,
            base_url: baseUrl.trim(),
            model: model.trim(),
            ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
          }),
        });
        const saveData = await saveRes.json();
        if (!saveRes.ok) throw new Error(saveData?.error?.message || `HTTP ${saveRes.status}`);
        applySettings(saveData as LLMSettings);
      }
      const res = await fetch("/api/engine/llm/test", { method: "POST" });
      const data = (await res.json()) as TestResult;
      setTestResult(data);
      if (data.ok) {
        toast({ kind: "success", message: `Connected to ${data.model} (${data.duration_ms ?? 0} ms).` });
      } else {
        toast({ kind: "error", message: data.error });
      }
    } catch (e) {
      setTestResult({ ok: false, error: (e as Error).message });
      toast({ kind: "error", message: (e as Error).message });
    } finally {
      setTesting(false);
    }
  };

  const usesKey = backend === "deepseek" || backend === "openai";

  return (
    <div data-testid="models-settings">
      <SectionTitle>Compute Mode</SectionTitle>
      {loadError ? (
        <SettingsCard className="p-4 text-[13px] text-red-500">
          Could not load LLM settings: {loadError}
        </SettingsCard>
      ) : (
        <SettingsCard className="p-4">
          <p className="mb-4 text-[13px] leading-5 text-muted">
            Choose where GPTHero runs language-model writing features (Humanizer, Expert Feedback, Grammar model pass, and Claim checks). Settings persist on the engine server.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {(["ollama", "deepseek", "openai"] as Backend[]).map((key) => {
              const on = backend === key;
              const Icon = key === "ollama" ? Laptop : Cloud;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={!ready || saving}
                  onClick={() => selectBackend(key)}
                  data-testid={`backend-${key}`}
                  className={cn(
                    "flex flex-col items-start rounded-2xl border p-3.5 text-left transition-colors focus-ring",
                    on
                      ? "border-ink bg-black/[0.04] ring-1 ring-ink/10"
                      : "border-gray-200 bg-white hover:border-gray-400",
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <Icon className="size-4 text-ink" strokeWidth={1.75} />
                    {on && <span className="rounded-full bg-ink px-2 py-0.5 text-[10px] font-medium text-white">Active</span>}
                  </div>
                  <p className="mt-2.5 text-[14px] font-semibold text-ink">{DEFAULTS[key].label}</p>
                  <p className="mt-1 text-[12px] leading-4 text-muted">{DEFAULTS[key].desc}</p>
                </button>
              );
            })}
          </div>
        </SettingsCard>
      )}

      <SectionTitle className="mt-10">Provider Configuration</SectionTitle>
      <SettingsCard className="p-4">
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save(false);
          }}
        >
          {usesKey && (
            <div className="sm:col-span-2">
              <label className="block text-[14px] text-ink" htmlFor="llm-api-key">
                API Key
                <span className="ml-2 text-[12px] text-muted">
                  {saved?.has_api_key ? `Saved (${saved.api_key_masked})` : "Not set"}
                </span>
              </label>
              <div className="mt-2 flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    id="llm-api-key"
                    type={showKey ? "text" : "password"}
                    className={`${field} pr-10`}
                    placeholder={
                      saved?.has_api_key
                        ? `Saved (${saved.api_key_masked}) — leave blank to keep`
                        : "sk-..."
                    }
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    autoComplete="off"
                    disabled={!ready || saving}
                    data-testid="llm-api-key"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    aria-label={showKey ? "Hide API key" : "Show API key"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted hover:text-ink focus-ring"
                  >
                    {showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                {saved?.has_api_key && (
                  <button
                    type="button"
                    onClick={() => void save(true)}
                    disabled={saving || testing}
                    className="h-9 shrink-0 rounded-full px-4 text-[13px] text-red-500 ring-1 ring-inset ring-red-200 hover:bg-red-50 focus-ring disabled:opacity-50"
                    data-testid="clear-api-key"
                  >
                    Clear key
                  </button>
                )}
              </div>
              <p className="mt-1.5 text-[12px] text-muted">
                Stored only on the engine server in <code>llm_settings.json</code> and never returned in plain text.
              </p>
            </div>
          )}

          <label className="block text-[14px] text-ink">
            {backend === "ollama" ? "Ollama URL" : "Base URL"}
            <input
              className={`${field} mt-2`}
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder={DEFAULTS[backend].base_url}
              disabled={!ready || saving}
              data-testid="llm-base-url"
            />
          </label>

          <label className="block text-[14px] text-ink">
            Model
            <input
              className={`${field} mt-2`}
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={DEFAULTS[backend].model}
              disabled={!ready || saving}
              data-testid="llm-model"
            />
          </label>

          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <button
              type="submit"
              disabled={!ready || saving || testing || !dirty}
              data-testid="save-llm-settings"
              className="inline-flex h-9 items-center gap-2 rounded-full bg-gray-500 px-5 text-[13px] font-medium text-gray-50 hover:bg-gray-600 focus-ring disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-muted"
            >
              {saving && <Loader2 className="size-3.5 animate-spin" />}
              Save settings
            </button>

            <button
              type="button"
              onClick={() => void runTest()}
              disabled={!ready || saving || testing}
              data-testid="test-llm-connection"
              className="inline-flex h-9 items-center gap-2 rounded-full px-5 text-[13px] font-medium text-ink ring-1 ring-inset ring-gray-300 hover:bg-black/[0.04] focus-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
              {testing && <Loader2 className="size-3.5 animate-spin" />}
              Test connection
            </button>

            {testResult && (
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium",
                  testResult.ok ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-600",
                )}
                data-testid="llm-test-result"
              >
                {testResult.ok ? (
                  <>
                    <CheckCircle2 className="size-3.5" />
                    Connected to {testResult.model} ({testResult.duration_ms ?? 0} ms)
                  </>
                ) : (
                  <>
                    <XCircle className="size-3.5" />
                    {testResult.error}
                  </>
                )}
              </span>
            )}
          </div>
        </form>
      </SettingsCard>

      <SectionTitle className="mt-10">AI Detection Engine</SectionTitle>
      <SettingsCard className="flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-black/[0.05]">
            <Cpu className="size-4 text-ink" strokeWidth={1.75} />
          </div>
          <div className="min-w-0">
            <p className="text-[14px] font-semibold text-ink">Local Vanguard Classifier (read-only)</p>
            <p className="mt-0.5 max-w-[520px] text-[13px] leading-5 text-muted">
              AI detection (<code>/scan</code>) always runs locally with the calibrated Vanguard model for sentence-level probabilities and calibration scores. The setting above controls the language model used for writing features.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <span className="rounded-full bg-black/[0.05] px-3 py-1 font-medium text-ink">
            Backend: {health?.model?.backend || "—"}
          </span>
          <span className="rounded-full bg-black/[0.05] px-3 py-1 font-medium text-ink">
            Device: {health?.model?.device || "—"}
          </span>
          <span
            className={cn(
              "rounded-full px-3 py-1 font-medium",
              health?.model?.loaded ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700",
            )}
          >
            {health?.model?.loaded ? "Loaded" : "Not loaded"}
          </span>
        </div>
      </SettingsCard>
    </div>
  );
}
