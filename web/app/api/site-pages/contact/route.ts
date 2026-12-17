import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

// Saves a contact note on this computer (data/site-pages/messages.jsonl). No email is sent.
export const runtime = "nodejs";
const FIELDS = ["kind", "name", "email", "organization", "role", "subject", "message"] as const;

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: { code: "invalid_request", message: "Body must be JSON." } }, { status: 400 });
  }
  const rec: Record<string, string> = {};
  for (const f of FIELDS) if (typeof body[f] === "string") rec[f] = (body[f] as string).slice(0, 5000);
  const email = rec.email || "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    return NextResponse.json({ error: { code: "invalid_email", message: "Enter a valid email address." } }, { status: 422 });
  if (!(rec.message || "").trim())
    return NextResponse.json({ error: { code: "empty_message", message: "Write a message." } }, { status: 422 });
  const dir = process.env.VERCEL ? "/tmp/gpthero/site-pages" : path.join(process.cwd(), "..", "data", "site-pages");
  try {
    await mkdir(dir, { recursive: true });
    await appendFile(path.join(dir, "messages.jsonl"), JSON.stringify({ ...rec, at: new Date().toISOString() }) + "\n");
  } catch {
    return NextResponse.json({ error: { code: "save_failed", message: "The message could not be saved." } }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
