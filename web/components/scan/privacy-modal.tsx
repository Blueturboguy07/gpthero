"use client";

import Link from "next/link";
import { useId } from "react";
import { Check, Database, EyeOff, Globe, HardDrive, Lock, Trash2 } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { isHostedClient } from "@/lib/publik/client";

// Must match the privacy policy (app/(site)/privacy-policy/page.tsx).
const ROWS = [
  {
    icon: EyeOff,
    text: "The AI scan sends your text from this browser to the GPTHero engine on your own computer or server. No outside service receives it, and no account can see it.",
  },
  {
    icon: Globe,
    text: "The plagiarism and hallucination checks are the exception: they send short search phrases from your text, and the details of your references, to public search services and citation indexes such as Crossref and OpenAlex.",
  },
  {
    icon: HardDrive,
    text: "GPTHero does not add your documents to any shared database or use them to check other people's work.",
  },
  {
    icon: Trash2,
    text: "A scan here stays in this browser tab. Scans that you save in the dashboard stay in a file on the computer that runs GPTHero. Delete them at any time in the dashboard settings.",
  },
  {
    icon: Database,
    text: "If you say yes, texts that you label go to a training store on this computer. You can delete them in Settings > Privacy.",
  },
];

// The hosted version (lib/publik): the scan goes through the publik API, and there is no training store.
const HOSTED_ROWS = [
  {
    icon: EyeOff,
    text: "The AI scan sends your text from this browser to GPTHero's detector on its own server, through the publik API. publik handles the sign-in and the payment.",
  },
  ROWS[1],
  ROWS[2],
  {
    icon: Trash2,
    text: "A scan here stays in this browser tab. Scans that you save in the dashboard stay on GPTHero's server for a while. Delete them at any time in the dashboard settings.",
  },
  {
    icon: Database,
    text: "Features with a language model send your text to the language model providers that publik uses. The hosted version keeps no texts to train a model.",
  },
];

/** "Privacy Guarantee" modal (home--modal-privacy-guarantee.png layout). */
export function PrivacyModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const titleId = useId();
  return (
    <Modal open={open} onClose={onClose} labelledBy={titleId}>
      <div className="mx-auto flex size-[66px] items-center justify-center rounded-full bg-blue-100">
        <Lock className="size-7 text-blue-400" strokeWidth={2} fill="#5984EF" stroke="#5984EF" aria-hidden />
      </div>
      <h2 id={titleId} className="mt-6 text-headline text-ink">
        Keeping <span className="text-blue-400">your writing</span> private is how GPTHero works.
      </h2>
      <ul className="mt-6 flex flex-col gap-5">
        {(isHostedClient() ? HOSTED_ROWS : ROWS).map(({ icon: Icon, text }) => (
          <li key={text} className="flex gap-5">
            <Icon className="mt-0.5 size-6 shrink-0 text-blue-400" strokeWidth={1.5} aria-hidden />
            <p className="max-w-[330px] text-[14px] font-light leading-[21px] text-ink">{text}</p>
          </li>
        ))}
      </ul>
      <div className="mt-9 flex flex-wrap items-center justify-between gap-4">
        <Link href="/privacy-policy" className="text-[14px] text-ink underline underline-offset-2 hover:opacity-80" onClick={onClose}>
          Read the privacy policy
        </Link>
        <Button variant="dark" size="lg" onClick={onClose} icon={null}>
          I understand
          <Check className="size-5" strokeWidth={1.75} aria-hidden />
        </Button>
      </div>
    </Modal>
  );
}
