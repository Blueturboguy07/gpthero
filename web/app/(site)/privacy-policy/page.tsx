import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/site-pages/legal-page";
import { isHosted } from "@/lib/publik/hosted";

export const metadata: Metadata = { title: "Privacy policy" };

// Every statement on this page follows the code (checked 2026-12-14). Change it when the code changes:
// stores: web/lib/dashboard/server-store.ts,
// engine/features/writing-studio/ws_store.py, engine/features/source-check/net.py, engine/features/site-interactive/sampler.py;
// outside requests: engine/features/source-check/search.py, verify.py, claims.py, finder.py, plagiarism.py,
// web/components/site-interactive/asr-worker.ts.

const ul = "list-disc pl-5 flex flex-col gap-1";

export default function Page() {
  if (isHosted()) return <HostedPolicy />;
  return (
    <LegalPage
      title="Privacy policy"
      updated="January 2, 2027"
      intro="GPTHero is software that you run yourself. This page explains what the software stores and where it sends data. The short answer: the AI scan stays on your computer. The plagiarism check sends short search phrases to public services."
      sections={[
        { id: "scope", title: "Who this covers", body: (<p>This policy describes the GPTHero software. It does not describe a hosted service, because the project does not run one. If someone else hosts GPTHero for you, that host sets its own rules.</p>) },
        {
          id: "data",
          title: "What GPTHero stores",
          body: (
            <>
              <p>On the computer that runs the GPTHero web app:</p>
              <ul className={ul}>
                <li>Dashboard scans, with their full text and results, your folders and your profile name: data/dashboard/db.json.</li>
              </ul>
              <p>On the computer that runs the GPTHero engine:</p>
              <ul className={ul}>
                <li>Writing replays (the text and its edit history) and the custom reviewers that you save: engine/features/writing-studio/data/studio.sqlite.</li>
                <li>The training store: engine/features/labels/data/labels.sqlite. For each AI scan on the public scanner it keeps the result, the model version, word and character counts and a fingerprint of the text (a SHA-256 hash and a MinHash), with your optional answer to &quot;who wrote this text?&quot; and your rating of the result. It keeps the text itself only if you say yes to training, and only for texts that you label. Your browser id is stored only as a hash. Turn it off or delete it in Settings &gt; Privacy.</li>
                <li>Answers from public services for the plagiarism check, with the search phrases that asked for them: data/source-check/cache.sqlite. GPTHero reuses an answer for up to 7 days.</li>
                <li>AI Vision totals and top public posts, only when the AI Vision sampler is on: data/site-interactive/ai-vision.sqlite.</li>
                <li>The engine log lists requests. It does not contain your text.</li>
              </ul>
              <p>In your browser: the scan on the public scanner, the dashboard draft, text that you typed and did not scan, and open results stay in session storage until you close the tab. The writing studio draft stays in local storage. The <Link href="/cookie-policy" className="text-ink underline">cookie policy</Link> lists each key.</p>
              <p>GPTHero has no user accounts and no analytics.</p>
            </>
          ),
        },
        { id: "text", title: "What happens to your text", body: (<><p>The web app sends your text to the GPTHero engine, which runs on the same computer or on a server that you choose. For the AI scan, the engine scores the text and returns the result. It does not keep the text, unless you said yes to the training store and labeled the text. The engine keeps text only for the features in section 2.</p><p>Features with a language model call a local Ollama server. Live Detection turns audio into text inside the browser. The audio never leaves it.</p><p>&quot;Report a Bug&quot; (the bug button) sends your report from your browser to publik: what you write, the screenshots that you add, your email if you give one, and the lines under &quot;Also sent&quot;. It never adds your text or your files by itself.</p></>) },
        {
          id: "third",
          title: "Outside services",
          body: (
            <>
              <p>These features send requests to outside services, and only when you use them:</p>
              <ul className={ul}>
                <li>Plagiarism check: sends quoted phrases of 10 to 12 words from your text to a web search (Yahoo, with DuckDuckGo as a fallback), Wikipedia and arXiv. Then it downloads the pages that match.</li>
                <li>Live Detection: on first use, the browser downloads the speech model (about 40 MB) from Hugging Face and its runtime from the jsDelivr CDN. It sends no audio and no text.</li>
                <li>AI Vision: when the sampler is on (it is off by default), the engine reads public posts from Bluesky and Hacker News. It sends none of your text.</li>
                <li>Engine set-up: on its first start, the engine downloads the detector model from Hugging Face. After that, it loads the model from its own folder. This request carries no text.</li>
              </ul>
              <p>The AI scan, the grammar check, the AI vocabulary check, Expert Feedback and Writing Replay make no outside request.</p>
            </>
          ),
        },
        { id: "children", title: "Children and schools", body: (<p>The AI scan keeps documents on the server that you run, so a school can keep student work inside its own network. The plagiarism check sends short phrases outside (see section 4). The school is responsible for its own consent and records rules.</p>) },
        { id: "rights", title: "Your choices", body: (<p>You can delete all dashboard scans with &quot;Delete all local data&quot; in the dashboard settings. You can clear the browser storage on the cookie policy page or in your browser settings. You can delete any file in section 2 at any time. Because the project holds no data about you, there is nothing to request from it.</p>) },
        { id: "changes", title: "Changes", body: (<p>We update this page when the software changes how it handles data. The date at the top shows the last change. Questions? Use the <a href="https://publikhq.com/report?app=gpthero" className="text-ink underline">bug report form of publik</a>. That form is on publik&apos;s site, and publik&apos;s privacy policy applies to it.</p>) },
      ]}
    />
  );
}

// The hosted version (PUBLIK_APP_TOKEN set): GPTHero runs on Vercel and every person signs in with publik.
// Stores: web/lib/publik/cookie-store.ts (two cookies), web/lib/dashboard/server-store.ts (/tmp folder per person),
// web/app/api/engine/[...path]/route.ts (detect through publik), engine/llm_provider.py (LLM through publik).
function HostedPolicy() {
  return (
    <LegalPage
      title="Privacy policy"
      updated="January 2, 2027"
      intro="This page covers the hosted version of GPTHero, which you open on the web and use with your publik account. It explains what GPTHero stores and where it sends your text. The short answer: a scan sends your text to GPTHero's detector on its own server, through the publik API. publik handles the sign-in and the payment."
      sections={[
        { id: "scope", title: "Who this covers", body: (<p>This policy describes the hosted version of GPTHero. The open-source version that you run yourself has its own rules: there, the AI scan stays on your computer.</p>) },
        {
          id: "data",
          title: "What GPTHero stores",
          body: (
            <>
              <ul className={ul}>
                <li>Two sign-in cookies in your browser (see the <Link href="/cookie-policy" className="text-ink underline">cookie policy</Link>). One holds a random ID for your browser. The other holds your publik sign-in record in encrypted form. After a sign-out, a third cookie keeps the old random IDs, so that they cannot sign you in again.</li>
                <li>Dashboard scans, with their full text and results, your folders and your profile name, in a folder for your browser on GPTHero&apos;s server. This scan history is temporary. The server can delete it at any time, for example when it restarts.</li>
                <li>Writing replays and saved reviewers, on GPTHero&apos;s server. This storage is temporary too.</li>
              </ul>
              <p>The hosted version has no training store. It keeps no labels and no texts to train a model.</p>
              <p>In your browser: the scan on the public scanner, the dashboard draft, text that you typed and did not scan, and open results stay in session storage until you close the tab or sign out of publik. The writing studio draft stays in local storage.</p>
            </>
          ),
        },
        { id: "text", title: "What happens to your text", body: (<><p>An AI scan sends your text to GPTHero&apos;s detector on its own server, through the publik API. The detector scores the text and returns the result. publik bills the scan to your publik balance.</p><p>Features with a language model (grammar check, Expert Feedback, the claim check, chat about a text) send your text to the language model providers that publik uses, through the publik API. Live Detection turns audio into text inside the browser. The audio never leaves it.</p><p>&quot;Report a Bug&quot; (the bug button) sends your report from your browser to publik: what you write, the screenshots that you add, your email if you give one, and the lines under &quot;Also sent&quot;. It never adds your text or your files by itself.</p></>) },
        { id: "publik", title: "publik", body: (<p>publik signs you in and handles the payment. GPTHero gets a key for your publik account from publik and keeps it on its server only. Your browser never gets the key. publik&apos;s own privacy policy covers what publik stores.</p>) },
        {
          id: "third",
          title: "Other outside services",
          body: (
            <ul className={ul}>
              <li>Plagiarism check: sends quoted phrases of 10 to 12 words from your text to a web search (Yahoo, with DuckDuckGo as a fallback), Wikipedia and arXiv. Then it downloads the pages that match.</li>
              <li>Live Detection: on first use, the browser downloads the speech model (about 40 MB) from Hugging Face and its runtime from the jsDelivr CDN.</li>
            </ul>
          ),
        },
        { id: "rights", title: "Your choices", body: (<p>You can delete all dashboard scans in the dashboard settings. You can sign out of publik in Settings &gt; Privacy: this deletes the two sign-in cookies, and the scans and rewrites in every open tab. You can clear the browser storage on the cookie policy page or in your browser settings.</p>) },
        { id: "changes", title: "Changes", body: (<p>We update this page when the hosted version changes how it handles data. The date at the top shows the last change. Questions? Use the <a href="https://publikhq.com/report?app=gpthero" className="text-ink underline">bug report form of publik</a>. That form is on publik&apos;s site, and publik&apos;s privacy policy applies to it.</p>) },
      ]}
    />
  );
}
