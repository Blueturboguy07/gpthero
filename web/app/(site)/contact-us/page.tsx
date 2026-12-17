import type { Metadata } from "next";
import Link from "next/link";
import { ContactForm } from "@/components/site-pages/contact-form";

export const metadata: Metadata = { title: "Contact us" };

export default function Page() {
  return (
    <section className="bg-paper px-6 py-12 md:pb-24 md:pt-20">
      <div className="mx-auto max-w-[836px] rounded-lg bg-white px-6 pb-8 pt-5 shadow-depth2">
        <h1 className="border-b border-line pb-2 text-[20px] font-medium leading-7 text-ink">Contact us</h1>
        <p className="mt-2 text-[14px] leading-7 text-ink">
          Do you have a question about GPTHero, its results or a shared server? Leave a note here. Your note is saved on this server
          for the person who runs it. GPTHero sends no email.
        </p>
        <p className="mt-4 text-[14px] leading-7 text-ink">The fastest route for some questions:</p>
        <ul className="list-disc pl-5 text-[14px] leading-7 text-ink">
          <li>Questions about results: read the <Link className="text-blue-500 underline" href="/faq">FAQ</Link>.</li>
          <li>API questions: see the <Link className="text-blue-500 underline" href="/developers">developer docs</Link>.</li>
          <li>Shared servers for a team or a school: pick the subject &quot;Set up a shared server&quot; below.</li>
          <li>Research use of the benchmark: see the <Link className="text-blue-500 underline" href="/research">research page</Link>.</li>
        </ul>
        <div className="mt-8"><ContactForm /></div>
      </div>
    </section>
  );
}
