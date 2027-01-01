// The publik store of the hosted version: GPTHero has no database, so each browser keeps its own record in a cookie.
//
//   gpthero_uid     the anonymous user ID: a random UUID and an HMAC of it ("<uuid>.<mac>"), so nobody can forge one.
//   gpthero_publik  the PublikUser record (it holds the person's publik key), encrypted with AES-256-GCM:
//                   "v1.<base64url(iv | ciphertext | tag)>", a random 12-byte IV for each write, the user ID as
//                   additional data (a record copied under another user ID does not open).
//   gpthero_out     the user IDs of the last sign-outs, joined with ".". An answer that was on its way at the sign-out
//                   can set the two cookies of the person again: an ID of this list is never signed in.
// The cookies are httpOnly, SameSite=Lax, Path=/ and Secure (except on http://127.0.0.1 or localhost, for tests).
// The keys come from PUBLIK_INSTALL_SECRET with HKDF-SHA256 (node:crypto); the secret itself encrypts nothing.
//
// Cookies belong to one request: a route handler calls sessionFrom(req), passes session.store to lib/publik/server.ts,
// and puts the changes on its answer with withCookies(session, res). Only route handlers do this (Next allows
// Set-Cookie only there and in Server Functions); pages and layouts never read these cookies.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { PublikStore, PublikUser } from "./server";

export const UID_COOKIE = "gpthero_uid";
export const RECORD_COOKIE = "gpthero_publik";
const OUT_COOKIE = "gpthero_out";
const OUT_MAX = 5;
const MAX_AGE = 180 * 24 * 3600; // seconds
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface Keys {
  enc: Buffer;
  mac: Buffer;
}
let cached: { secret: string; keys: Keys } | null = null;
function keys(): Keys {
  const secret = process.env.PUBLIK_INSTALL_SECRET ?? "";
  if (secret.length < 32) throw new Error("Set PUBLIK_INSTALL_SECRET on the server: 32 or more random characters.");
  if (cached?.secret === secret) return cached.keys;
  const derive = (info: string) => Buffer.from(hkdfSync("sha256", secret, "gpthero-publik-cookies", info, 32));
  const k = { enc: derive("record-aes-256-gcm-v1"), mac: derive("uid-hmac-sha256-v1") };
  cached = { secret, keys: k };
  return k;
}

const macOf = (uid: string) => createHmac("sha256", keys().mac).update(uid).digest("base64url");

function signUid(uid: string): string {
  return `${uid}.${macOf(uid)}`;
}

/** The user ID from a signed cookie value, or null when it is missing, malformed or forged. */
export function verifyUid(value: string | undefined): string | null {
  if (!value) return null;
  const dot = value.indexOf(".");
  if (dot < 0) return null;
  const uid = value.slice(0, dot);
  if (!UUID_RE.test(uid)) return null;
  const given = Buffer.from(value.slice(dot + 1));
  const want = Buffer.from(macOf(uid));
  return given.length === want.length && timingSafeEqual(given, want) ? uid : null;
}

export function sealRecord(uid: string, user: PublikUser): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keys().enc, iv);
  c.setAAD(Buffer.from(uid));
  const body = Buffer.concat([c.update(JSON.stringify(user), "utf8"), c.final()]);
  return `v1.${Buffer.concat([iv, body, c.getAuthTag()]).toString("base64url")}`;
}

/** The record from a cookie value, or null when it is missing, from another user ID, or does not open. */
export function openRecord(uid: string, value: string | undefined): PublikUser | null {
  if (!value?.startsWith("v1.")) return null;
  try {
    const raw = Buffer.from(value.slice(3), "base64url");
    if (raw.length < 12 + 16 + 2) return null;
    const d = createDecipheriv("aes-256-gcm", keys().enc, raw.subarray(0, 12));
    d.setAAD(Buffer.from(uid));
    d.setAuthTag(raw.subarray(raw.length - 16));
    const text = Buffer.concat([d.update(raw.subarray(12, raw.length - 16)), d.final()]).toString("utf8");
    const u = JSON.parse(text) as PublikUser;
    return typeof u?.key === "string" && typeof u.installId === "string" ? u : null;
  } catch {
    return null;
  }
}

function readCookies(req: Request): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of (req.headers.get("cookie") || "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    if (name && !out.has(name)) out.set(name, part.slice(i + 1).trim());
  }
  return out;
}

/** A store for one request and one person. Writes stay in memory until withCookies() puts them on the answer. */
export class CookieStore implements PublikStore {
  readonly uid: string;
  private record: PublikUser | null;
  dirty = false;
  constructor(uid: string, initial: PublikUser | null) {
    this.uid = uid;
    this.record = initial;
  }
  async get(userId: string): Promise<PublikUser | null> {
    return userId === this.uid && this.record ? { ...this.record } : null;
  }
  async set(userId: string, user: PublikUser): Promise<void> {
    if (userId !== this.uid) return;
    this.record = { ...user };
    this.dirty = true;
  }
  async delete(userId: string): Promise<void> {
    if (userId !== this.uid) return;
    this.record = null;
    this.dirty = true;
  }
  /** The record as it is now (for the route that needs it after ensureUser). A secret: server only. */
  current(): PublikUser | null {
    return this.record ? { ...this.record } : null;
  }
}

export interface PublikSession {
  userId: string;
  store: CookieStore;
  /** the user ID cookie is new (or was forged): the answer sets it */
  newUid: boolean;
  /** the answer clears both cookies and remembers the user ID in `out` (sign out) */
  clear: boolean;
  /** the user IDs that signed out in this browser, the newest first */
  out: string[];
  secure: boolean;
}

function isSecure(req: Request): boolean {
  const url = new URL(req.url);
  const proto = (req.headers.get("x-forwarded-proto") || url.protocol.replace(":", "")).split(",")[0].trim();
  if (proto === "https") return true;
  // Plain http only for a test server on this computer; any other host keeps the Secure flag (the browser drops the cookie).
  return !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
}

/** The session of this request: the verified user ID (or a new one) and a store with its decrypted record. */
export function sessionFrom(req: Request): PublikSession {
  const jar = readCookies(req);
  const out = (jar.get(OUT_COOKIE) ?? "").split(".", OUT_MAX).filter((id) => UUID_RE.test(id));
  const uid = verifyUid(jar.get(UID_COOKIE));
  const known = uid && !out.includes(uid) ? uid : null;
  const userId = known ?? randomUUID();
  const record = known ? openRecord(userId, jar.get(RECORD_COOKIE)) : null;
  return { userId, store: new CookieStore(userId, record), newUid: !known, clear: false, out, secure: isSecure(req) };
}

function cookie(name: string, value: string, maxAge: number, secure: boolean): string {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** Put the session's cookie changes on an answer (Set-Cookie headers). Returns the same answer. */
export function withCookies<T extends Response>(s: PublikSession, res: T): T {
  if (s.clear) {
    res.headers.append("set-cookie", cookie(UID_COOKIE, "", 0, s.secure));
    res.headers.append("set-cookie", cookie(RECORD_COOKIE, "", 0, s.secure));
    const out = s.newUid ? s.out : [s.userId, ...s.out].slice(0, OUT_MAX);
    if (out.length) res.headers.append("set-cookie", cookie(OUT_COOKIE, out.join("."), MAX_AGE, s.secure));
    return res;
  }
  // Only a request that wrote a record gives the browser an ID: a visit that never needed publik leaves no cookie.
  const rec = s.store.current();
  if (s.newUid && !s.store.dirty) return res;
  if (s.newUid || s.store.dirty) res.headers.append("set-cookie", cookie(UID_COOKIE, signUid(s.userId), MAX_AGE, s.secure));
  if (s.store.dirty) {
    res.headers.append("set-cookie", rec ? cookie(RECORD_COOKIE, sealRecord(s.userId, rec), MAX_AGE, s.secure) : cookie(RECORD_COOKIE, "", 0, s.secure));
  }
  return res;
}
