// What a person has left (hosted version): GET /api/publik/left, the words of it, and when the page reads it.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import ts from "typescript";

const base = import.meta.url;
registerHooks({
  resolve(specifier, context, next) {
    if (!/^(@\/|\.)/.test(specifier) || context.parentURL.includes("node_modules")) return next(specifier, context);
    const [path, query] = specifier.split("?");
    const url = path.startsWith("@/") ? new URL(`../${path.slice(2)}`, base) : new URL(path, context.parentURL);
    const end = ["", ".tsx", ".ts"].find((e) => /\.\w+$/.test(url.pathname + e) && existsSync(new URL(url.pathname + e, base)));
    return { url: new URL(url.pathname + end, base).href + (query ? `?${query}` : ""), shortCircuit: true };
  },
  load(url, context, next) {
    if (url.includes("node_modules") || !/\.(ts|json)(\?|$)/.test(url)) return next(url, context);
    const source = readFileSync(new URL(url.split("?")[0]), "utf8");
    if (/\.json(\?|$)/.test(url)) return { format: "module", source: `export default ${source}`, shortCircuit: true };
    const compilerOptions = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 };
    return { format: "module", source: ts.transpileModule(source, { compilerOptions }).outputText, shortCircuit: true };
  },
});

const M = 1_000_000;
const wallet = (w) => ({ object: "wallet", claim_state: "claimed", top_up_url: "https://publikhq.com/wallet/add", plan: { kind: "pack" }, week: { used_micros: 0, budget_micros: null, resets_at: "2027-01-24T12:00:00+00:00" }, ...w });
const onPlan = (used, more = {}) => wallet({ balance_micros: 8 * M - used, plan: { kind: "plan", label: "Basic" }, week: { used_micros: used, budget_micros: 8 * M, resets_at: "2027-01-24T12:00:00+00:00" }, ...more });

test("the server answers what is left, and never the key", async () => {
  const { leftFor } = await import("../lib/publik/server.ts");
  const { balanceLevel, balanceNote, balanceWords } = await import("../lib/publik/balance.ts");
  const key = "pk_live_secret_of_the_person";
  const store = (claimed = true) => ({ get: async () => ({ key, claimed, installId: "i" }) });
  let asked = 0;
  const say = async (answer, s = store()) => {
    globalThis.fetch = async (url, init) => {
      asked++;
      assert.equal(String(url), "https://publikhq.com/api/v1/wallet");
      assert.equal(init.headers.authorization, `Bearer ${key}`);
      return answer();
    };
    const b = await leftFor(s, "me");
    assert.ok(!JSON.stringify(b).includes("pk_"), "no key in the answer");
    return b && [balanceWords(b), balanceLevel(b), balanceNote(b)];
  };
  const json = (body, status = 200) => () => Response.json(body, { status });
  const few = "This can be too little for a rewrite of 500 words. A scan uses much less.";
  const none = "There is not enough left for a rewrite.";
  const day = "Your plan resets on January 24.";

  // No plan: dollars, the same figure as on publik.
  assert.deepEqual(await say(json(wallet({ balance_micros: 3_120_400 }))), ["$3.12 left", "ok", null]);
  assert.deepEqual(await say(json(wallet({ balance_micros: 80_000 }))), ["$0.08 left", "low", few]);
  assert.deepEqual(await say(json(wallet({ balance_micros: 0, plan: { kind: "none" } }))), ["$0.00 left", "empty", `${none} Add credit or take a plan to go on.`]);
  assert.deepEqual((await say(json(wallet({ balance_micros: -250_000 }))))[0], "$0.00 left");
  // With a plan: a share, never an amount.
  assert.deepEqual(await say(json(onPlan(2.08 * M))), ["74% of your plan left", "ok", day]);
  assert.deepEqual(await say(json(onPlan(7.95 * M))), ["1% of your plan left", "low", `${few} ${day}`]);
  assert.deepEqual((await say(json(onPlan(7.99 * M))))[0], "under 1% of your plan left");
  // 100% only when nothing is used, as on publik's pages.
  assert.deepEqual((await say(json(onPlan(0))))[0], "100% of your plan left");
  assert.deepEqual((await say(json(onPlan(0.03 * M))))[0], "99% of your plan left");
  assert.deepEqual(await say(json(onPlan(8 * M))), ["0% of your plan left", "empty", `${none} Add credit to go on now. ${day}`]);
  assert.deepEqual(await say(json(onPlan(9 * M, { balance_micros: 2 * M, pack: { remaining_micros: 2 * M } }))), ["0% of your plan left", "ok", `Your extra credit pays now. ${day}`]);
  assert.deepEqual(await say(json(onPlan(M, { balance_micros: 9 * M, grant: { remaining_micros: 2 * M } }))), ["88% of your plan left", "ok", `You also have extra credit. ${day}`]);
  assert.deepEqual(await say(json(onPlan(0, { week: null }))), ["Your plan is active", "ok", null]);
  // publik does not say it, or says no: nothing, and no error.
  for (const status of [401, 402, 429, 500, 503]) assert.equal(await say(json({ error: { type: "x", message: "no" } }, status)), null, String(status));
  assert.equal(await say(() => new Response("<!doctype html><title>Checkpoint</title>", { status: 403 })), null);
  assert.equal(await say(() => new Response("<!doctype html>", { status: 200 })), null);
  assert.equal(await say(() => Promise.reject(new TypeError("fetch failed"))), null);
  // Not signed in: publik is not asked.
  const before = asked;
  assert.equal(await say(json(onPlan(0)), store(false)), null);
  assert.equal(asked, before);
  // Only a page of publik becomes a link.
  globalThis.fetch = async () => Response.json(wallet({ balance_micros: M, top_up_url: "https://evil.example/wallet" }));
  assert.equal((await leftFor(store(), "me")).url, null);
});

/** One page with its own memory. `left` answers GET /api/publik/left. */
let n = 0;
async function page(hosted = true) {
  const p = { state: "claimed", left: async () => ({ left: M }), reads: 0 };
  const quiet = { getItem: () => null, setItem() {}, removeItem() {} };
  Object.assign(globalThis, { window: { addEventListener() {}, stop() {}, location: { pathname: "/", search: "", replace() {} } }, localStorage: quiet, sessionStorage: quiet });
  globalThis.fetch = async (url) => {
    if (String(url).endsWith("/state")) return Response.json({ state: p.state });
    if (String(url).endsWith("/signout")) return Response.json({});
    assert.ok(String(url).endsWith("/left"), String(url));
    p.reads++;
    return Response.json({ left: await p.left() });
  };
  p.publik = await import(`../lib/publik/client.ts?page=${++n}`);
  p.publik.initPublik(hosted, "");
  await p.publik.ensureLoaded();
  return p;
}
const tick = () => new Promise((r) => setImmediate(() => setImmediate(r)));

test("the next person never sees the balance of the person before, also not from a late answer", async () => {
  const p = await page();
  p.left = async () => "of the first person";
  await p.publik.readLeft();
  assert.equal(p.publik.getSnapshot().left, "of the first person");
  // publik ended the sign-in, and another person signs in on the same page.
  let late;
  p.left = () => new Promise((done) => (late = () => done("of the first person, late")));
  const first = p.publik.readLeft();
  p.state = "sign_in";
  await p.publik.refresh();
  assert.equal(p.publik.getSnapshot().left, null);
  p.state = "claimed";
  await p.publik.refresh();
  p.left = async () => "of the second person";
  const second = p.publik.readLeft();
  late();
  await Promise.all([first, second]);
  assert.equal(p.publik.getSnapshot().left, "of the second person");
  await p.publik.signOut();
  assert.equal(p.publik.getSnapshot().left, null);
});

test("the balance is read one time after a scan or a rewrite, and not again and again", async (t) => {
  const p = await page();
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  p.publik.freshLeft();
  await tick();
  for (let i = 0; i < 20; i++) p.publik.freshLeft();
  await tick();
  assert.equal(p.reads, 1, "a page that opens, and 20 more looks");
  // A rewrite: 12 steps, each right after the one before.
  for (let i = 0; i < 12; i++) {
    await p.publik.spending(async () => t.mock.timers.tick(20_000));
    t.mock.timers.tick(50);
  }
  assert.equal(p.reads, 1, "nothing during the rewrite");
  t.mock.timers.tick(3000);
  await tick();
  assert.equal(p.reads, 2, "one time after it");
  // A scan that fails gives its own error, and the balance is read too.
  await assert.rejects(p.publik.spending(() => Promise.reject(new Error("402"))), /402/);
  t.mock.timers.tick(3000);
  await tick();
  assert.equal(p.reads, 3);
  t.mock.timers.tick(29_000);
  p.publik.freshLeft();
  await tick();
  assert.equal(p.reads, 3);
  t.mock.timers.tick(2000);
  p.publik.freshLeft();
  await tick();
  assert.equal(p.reads, 4, "back in the tab after 30 s");
});

test("the local version asks for nothing", async (t) => {
  const p = await page(false);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  assert.equal(await p.publik.spending(async () => 7), 7);
  t.mock.timers.tick(60_000);
  await tick();
  assert.equal(p.reads, 0);
});

test("a component that asks if the version is hosted runs in the browser", () => {
  // In a server component the answer is always "local": the settings of the hosted version said "GPTHero is free and runs on this computer".
  const files = ["../components/", "../app/"].flatMap((d) => readdirSync(new URL(d, base), { recursive: true }).filter((f) => f.endsWith(".tsx")).map((f) => d + f));
  const wrong = files.filter((f) => {
    const s = readFileSync(new URL(f, base), "utf8");
    return /\b(isHostedClient|useHosted|usePublik)\(/.test(s) && !/^"use client"/.test(s);
  });
  assert.deepEqual(wrong, []);
});

test("one read after one scan, also when the balance is older than 30 s and other parts of the page look", async (t) => {
  const p = await page();
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  p.publik.freshLeft();
  await tick();
  assert.equal(p.reads, 1);
  t.mock.timers.tick(60_000);
  await p.publik.spending(async () => p.publik.freshLeft());
  t.mock.timers.tick(1000);
  p.publik.freshLeft(); // the result opens
  await tick();
  assert.equal(p.reads, 1, "the scan is not in the balance yet");
  t.mock.timers.tick(2000);
  await tick();
  assert.equal(p.reads, 2);
  t.mock.timers.tick(31_000);
  p.publik.freshLeft();
  await tick();
  assert.equal(p.reads, 3, "later the page looks again as always");
});

test("another person signs in in another tab: this tab shows the new balance at once", async () => {
  const p = await page();
  const local = new Map();
  let heard;
  Object.assign(globalThis.localStorage, { getItem: (k) => local.get(k) ?? null, setItem: (k, v) => local.set(k, v) });
  globalThis.window.addEventListener = (kind, fn) => kind === "storage" && fn.name === "heardSignIn" && (heard ??= fn);
  p.publik.initPublik(false, "");
  p.publik.initPublik(true, "");
  await p.publik.refresh();
  p.left = async () => "of the first person";
  await p.publik.readLeft();
  const key = "gpthero:sign-ins";
  assert.equal(local.get(key), undefined, "a normal check tells nothing");
  // The other tab: publik ended the sign-in, then the second person signs in.
  const other = await import("../lib/publik/client.ts?page=other");
  other.initPublik(true, "");
  p.state = "sign_in";
  await other.refresh();
  assert.equal(local.get(key), "none");
  p.state = "claimed";
  await other.refresh();
  assert.ok(Number(local.get(key)) > 0);
  p.left = async () => "of the second person";
  assert.ok(heard, "the tab listens");
  heard({ key });
  assert.equal(p.publik.getSnapshot().left, null, "the number of the first person goes away at once");
  await tick();
  assert.equal(p.publik.getSnapshot().left, "of the second person");
});
