"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";

const input = "mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-[14px] outline-none focus:border-ink focus:ring-2 focus:ring-ink/10 aria-[invalid=true]:border-red-500";

function Field({ label, children, error }: { label: string; children: ReactNode; error?: string }) {
  return (
    <label className="block text-label-md text-ink">
      {label}
      {children}
      {error ? <span role="alert" className="mt-1 block text-body-sm font-normal text-red-500">{error}</span> : null}
    </label>
  );
}
const Select = ({ name, options }: { name: string; options: string[] }) => (
  <select name={name} defaultValue="" className={input}>
    <option value="" disabled>Select</option>
    {options.map((o) => <option key={o}>{o}</option>)}
  </select>
);

/** Contact form. The note is saved on this server through /api/site-pages/contact. */
export function ContactForm() {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [err, setErr] = useState<Record<string, string>>({});
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const body: Record<string, string> = { kind: "contact" };
    fd.forEach((v, k) => (body[k] = String(v)));
    setState("busy");
    setErr({});
    try {
      const r = await fetch("/api/site-pages/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (r.ok) return setState("done");
      const j = await r.json().catch(() => null);
      const code = j?.error?.code as string | undefined;
      setErr(code === "invalid_email" ? { email: j.error.message } : code === "empty_message" ? { message: j.error.message } : { form: j?.error?.message || "Something went wrong. Try again." });
    } catch {
      setErr({ form: "The server did not answer. Your note was not saved. Try again." });
    }
    setState("idle");
  }
  if (state === "done")
    return (
      <div role="status" className="flex flex-col items-center gap-3 py-10 text-center" data-testid="form-done">
        <CheckCircle2 className="size-10 text-green-500" />
        <h3 className="text-title-lg text-ink">Note saved</h3>
        <p className="max-w-[360px] text-body-md text-muted">Your note is saved on this server, in data/site-pages/messages.jsonl. GPTHero sends no email. The person who runs this server reads the file.</p>
      </div>
    );
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name"><input name="name" className={input} /></Field>
        <Field label="Email" error={err.email}><input name="email" type="email" aria-invalid={!!err.email} className={input} /></Field>
        <Field label="Organization"><input name="organization" className={input} /></Field>
        <Field label="Role"><input name="role" className={input} /></Field>
      </div>
      <Field label="Subject"><Select name="subject" options={["General question", "Bug report", "Set up a shared server", "Research use", "Other"]} /></Field>
      <Field label="Message" error={err.message}>
        <textarea name="message" rows={5} aria-invalid={!!err.message} className={input + " h-auto py-2"} />
      </Field>
      {err.form ? <p role="alert" className="text-body-sm text-red-500">{err.form}</p> : null}
      <Button type="submit" variant="dark" size="lg" loading={state === "busy"} className="w-full">Submit</Button>
    </form>
  );
}
