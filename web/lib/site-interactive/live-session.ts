"use client";

// Live Detection session: capture audio in the browser, transcribe it in a
// worker (whisper-tiny.en), score the transcript through /api/engine/detect.
// Audio is never sent anywhere. Only transcript text goes to the local engine.

import { detect, errorMessage } from "@/lib/scan/engine";
import type { DetectResult, DocClass } from "@/lib/scan/types";

export type LiveSource = "tab" | "mic" | "file";
export interface Entry {
  t: number;
  text: string;
}
export interface Point {
  t: number;
  ai: number;
  cls: DocClass;
}
export interface LiveState {
  phase: "idle" | "loading" | "live" | "stopping" | "done" | "error";
  modelProgress: number;
  modelReady: boolean;
  source: LiveSource | null;
  elapsed: number;
  entries: Entry[];
  chars: number;
  sinceScan: number;
  scanning: boolean;
  pending: number;
  points: Point[];
  result: DetectResult | null;
  level: number[];
  error: string | null;
  notice: string | null;
}

export const SCAN_EVERY = 850;
export const MIN_CHARS = 250;
const RATE = 16000;
const CHUNK_S = 8;

export const initialState: LiveState = {
  phase: "idle",
  modelProgress: 0,
  modelReady: false,
  source: null,
  elapsed: 0,
  entries: [],
  chars: 0,
  sinceScan: 0,
  scanning: false,
  pending: 0,
  points: [],
  result: null,
  level: new Array(20).fill(0),
  error: null,
  notice: null,
};

const WORKLET = `class P extends AudioWorkletProcessor{process(i){const c=i[0]&&i[0][0];if(c)this.port.postMessage(c.slice());return true}}registerProcessor('litmus-cap',P);`;

let worker: Worker | null = null;
let workerReady = false;
let nextId = 1;
const waiters = new Map<number, (t: string) => void>();
const modelListeners = new Set<(p: number, ready: boolean, err?: string) => void>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("../../components/site-interactive/asr-worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent) => {
    const m = e.data;
    if (m.type === "progress") modelListeners.forEach((f) => f(m.value, false));
    else if (m.type === "ready") {
      workerReady = true;
      modelListeners.forEach((f) => f(1, true));
    } else if (m.type === "error") {
      worker?.terminate();
      worker = null;
      modelListeners.forEach((f) => f(0, false, m.message));
    } else if (m.type === "text") {
      waiters.get(m.id)?.(m.text || "");
      waiters.delete(m.id);
    }
  };
  return worker;
}

function rms(a: Float32Array) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * a[i];
  return Math.sqrt(s / Math.max(1, a.length));
}

function clean(t: string) {
  return t
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export class LiveSession {
  state: LiveState = { ...initialState };
  private listeners = new Set<(s: LiveState) => void>();
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private buf: Float32Array[] = [];
  private bufLen = 0;
  private chunkStart = 0;
  private fedSamples = 0;
  private startedAt = 0;
  private timer = 0;
  private queue: Promise<void> = Promise.resolve();
  private scanQueue: Promise<void> = Promise.resolve();
  private stopped = false;
  private lastLevel = 0;
  private fileAbort = false;
  title = "";

  subscribe(fn: (s: LiveState) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private set(p: Partial<LiveState>) {
    this.state = { ...this.state, ...p };
    this.listeners.forEach((l) => l(this.state));
  }

  get text() {
    return this.state.entries.map((e) => e.text).join(" ");
  }

  /** Download and start the speech model (cached by the browser after the first time). */
  private loadModel(): Promise<void> {
    if (workerReady) {
      this.set({ modelReady: true, modelProgress: 1 });
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const f = (p: number, ready: boolean, err?: string) => {
        if (err) {
          modelListeners.delete(f);
          reject(new Error(err));
        } else if (ready) {
          modelListeners.delete(f);
          this.set({ modelReady: true, modelProgress: 1 });
          resolve();
        } else this.set({ modelProgress: p });
      };
      modelListeners.add(f);
      getWorker().postMessage({ type: "load" });
    });
  }

  async start(source: LiveSource, file?: File, title = "") {
    this.title = title;
    this.stopped = false;
    this.fileAbort = false;
    this.buf = [];
    this.bufLen = 0;
    this.chunkStart = 0;
    this.fedSamples = 0;
    this.state = { ...initialState, source, phase: "loading" };
    this.listeners.forEach((l) => l(this.state));
    try {
      let stream: MediaStream | null = null;
      if (source === "tab") {
        if (!navigator.mediaDevices?.getDisplayMedia) throw new Error("This browser cannot share tab audio. Use desktop Chrome or Edge, or use the microphone.");
        stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        stream.getVideoTracks().forEach((t) => t.stop());
        if (!stream.getAudioTracks().length) {
          stream.getTracks().forEach((t) => t.stop());
          throw new Error("No audio was shared. Pick a browser tab and tick \"Share tab audio\".");
        }
      } else if (source === "mic") {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot use the microphone here.");
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      await this.loadModel();
      if (this.stopped) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }
      this.startedAt = performance.now();
      this.set({ phase: "live" });
      if (source === "file") {
        void this.feedFile(file!);
      } else if (stream) {
        this.stream = stream;
        stream.getAudioTracks()[0].addEventListener("ended", () => void this.stop());
        await this.attach(stream);
        this.timer = window.setInterval(() => this.set({ elapsed: (performance.now() - this.startedAt) / 1000 }), 500);
      }
    } catch (e) {
      const err = e as Error;
      this.set({
        phase: "error",
        error:
          err.name === "NotAllowedError"
            ? "Permission was denied. Allow access and try again."
            : err.name === "NotFoundError"
              ? "No microphone was found."
              : err.message || "Could not start.",
      });
    }
  }

  private async attach(stream: MediaStream) {
    const ctx = new AudioContext({ sampleRate: RATE });
    this.ctx = ctx;
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
    await ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, "litmus-cap");
    node.port.onmessage = (e) => this.push(e.data as Float32Array);
    src.connect(node);
    // keep the graph alive without playing the audio back
    const mute = ctx.createGain();
    mute.gain.value = 0;
    node.connect(mute).connect(ctx.destination);
  }

  private async feedFile(file: File) {
    try {
      const ab = await file.arrayBuffer();
      const tmp = new AudioContext();
      const dec = await tmp.decodeAudioData(ab);
      void tmp.close();
      const off = new OfflineAudioContext(1, Math.ceil(dec.duration * RATE), RATE);
      const s = off.createBufferSource();
      s.buffer = dec;
      s.connect(off.destination);
      s.start();
      const mono = (await off.startRendering()).getChannelData(0);
      const step = RATE * CHUNK_S;
      for (let i = 0; i < mono.length && !this.fileAbort; i += step) {
        this.push(mono.slice(i, i + step));
        // wait until the transcript queue has caught up (also keeps the page responsive)
        await this.queue;
        await new Promise((r) => setTimeout(r, 50));
      }
      if (!this.fileAbort) await this.stop();
    } catch (e) {
      this.set({ phase: "error", error: "Could not read this audio file. Try a WAV, MP3 or M4A file." + ((e as Error).message ? "" : "") });
    }
  }

  private push(a: Float32Array) {
    this.buf.push(a);
    this.bufLen += a.length;
    this.fedSamples += a.length;
    const now = performance.now();
    if (now - this.lastLevel > 100) {
      this.lastLevel = now;
      const lv = [...this.state.level.slice(1), Math.min(1, rms(a) * 8)];
      this.set({ level: lv, ...(this.state.source === "file" ? { elapsed: this.fedSamples / RATE } : {}) });
    }
    if (this.bufLen >= CHUNK_S * RATE) this.cut();
  }

  private cut() {
    if (this.bufLen === 0) return;
    const audio = new Float32Array(this.bufLen);
    let o = 0;
    for (const b of this.buf) {
      audio.set(b, o);
      o += b.length;
    }
    const t0 = this.chunkStart;
    this.chunkStart += this.bufLen / RATE;
    this.buf = [];
    this.bufLen = 0;
    if (audio.length < RATE * 1 || rms(audio) < 0.004) return; // too short or silent
    this.set({ pending: this.state.pending + 1 });
    this.queue = this.queue.then(async () => {
      const id = nextId++;
      const text = await new Promise<string>((res) => {
        waiters.set(id, res);
        getWorker().postMessage({ type: "transcribe", id, audio }, [audio.buffer]);
      });
      const t = clean(text);
      const entries = t.length > 1 ? [...this.state.entries, { t: t0, text: t }] : this.state.entries;
      const added = t.length > 1 ? t.length + 1 : 0;
      this.set({
        entries,
        chars: this.state.chars + added,
        sinceScan: this.state.sinceScan + added,
        pending: this.state.pending - 1,
      });
      if (this.state.sinceScan >= SCAN_EVERY && this.state.chars >= MIN_CHARS && !this.stopped) void this.scan();
    });
  }

  /** Scan the whole transcript. Calls are serialised. */
  scan(): Promise<void> {
    if (this.state.chars < MIN_CHARS) {
      this.set({ notice: `GPTHero needs at least ${MIN_CHARS} characters of speech to scan. ${this.state.chars} so far.` });
      return Promise.resolve();
    }
    this.scanQueue = this.scanQueue.then(async () => {
      const text = this.text;
      this.set({ scanning: true, notice: null, sinceScan: 0 });
      try {
        const r = await detect(text);
        const d = r.document;
        const t = this.state.source === "file" ? this.state.elapsed : (performance.now() - this.startedAt) / 1000;
        this.set({
          result: r,
          scanning: false,
          points: [...this.state.points, { t: Math.round(t), ai: Math.round(d.class_probabilities.ai * 100), cls: d.class }],
        });
      } catch (e) {
        this.set({ scanning: false, notice: errorMessage(e) });
      }
    });
    return this.scanQueue;
  }

  async stop() {
    if (this.stopped || this.state.phase === "idle" || this.state.phase === "done" || this.state.phase === "error") return;
    this.stopped = true;
    this.fileAbort = this.state.source !== "file" ? true : this.fileAbort;
    this.set({ phase: "stopping" });
    clearInterval(this.timer);
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close();
    this.ctx = null;
    this.stream = null;
    this.cut();
    await this.queue;
    if (this.state.chars >= MIN_CHARS) await this.scan();
    else if (this.state.chars > 0) this.set({ notice: `Too little speech for a final scan (${this.state.chars} of ${MIN_CHARS} characters).` });
    // The finished session stays in this tab (memory only). It is not saved to the dashboard scans.
    this.set({ phase: "done", elapsed: this.state.source === "file" ? this.state.elapsed : (performance.now() - this.startedAt) / 1000 });
  }

  abortFile() {
    this.fileAbort = true;
  }

  reset() {
    this.state = { ...initialState, modelReady: workerReady };
    this.listeners.forEach((l) => l(this.state));
  }
}
