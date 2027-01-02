import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/site-pages/legal-page";
import { CookieTable } from "@/components/site-pages/cookie-table";
import { isHosted } from "@/lib/publik/hosted";

export const metadata: Metadata = { title: "Cookie policy" };

export default function Page() {
  if (isHosted()) return <HostedCookies />;
  return (
    <LegalPage
      title="Cookie policy"
      updated="January 2, 2027"
      intro="GPTHero does not use tracking or advertising cookies. This page lists what the app keeps in your browser and why."
      sections={[
        { id: "what", title: "What are cookies and local storage", body: (<p>Cookies and local storage are small records that a site keeps in your browser. A site can use them to remember a choice or a draft.</p>) },
        { id: "use", title: "What GPTHero keeps", body: (<><p>GPTHero sets no cookies. It uses two kinds of browser storage:</p><ul className="list-disc pl-5"><li>Local storage (kept until you clear it): the current draft of the writing studio, the last citation style that you picked, if the humanizer shows its details, the number of texts that you scanned, and for the training store a random install id, your question settings and when GPTHero last asked for your consent.</li><li>Session storage (cleared when you close the tab): the scan that you see on the public scanner and on the plagiarism page, the scan that a scanned version came from, the versions of your last 5 humanizer runs, the draft of the dashboard editor, text that you typed and did not scan, plagiarism and review results, and text that one tool hands to another.</li></ul><p>Your dashboard scans are not in the browser. They are stored in a file on the computer that runs GPTHero (data/dashboard/db.json). Writing replays are stored by the GPTHero engine. The <Link href="/privacy-policy#data" className="text-ink underline">privacy policy</Link> lists every place.</p></>) },
        { id: "no", title: "What GPTHero does not use", body: (<p>No analytics, no advertising, no cross-site tracking and no third-party cookies. Nothing in the browser is sent to an outside company.</p>) },
        { id: "live", title: "See and clear it", body: (<CookieTable />) },
        { id: "control", title: "Your control", body: (<p>You can block or delete these records in your browser settings at any time. The app still works, but it forgets your drafts and open results.</p>) },
      ]}
    />
  );
}

// The hosted version: the sign-in cookies of web/lib/publik/cookie-store.ts.
function HostedCookies() {
  return (
    <LegalPage
      title="Cookie policy"
      updated="January 2, 2027"
      intro="GPTHero does not use tracking or advertising cookies. This page lists what the hosted version keeps in your browser and why."
      sections={[
        { id: "what", title: "What are cookies and local storage", body: (<p>Cookies and local storage are small records that a site keeps in your browser. A site can use them to remember a choice, a draft or a sign-in.</p>) },
        {
          id: "cookies",
          title: "The sign-in cookies",
          body: (
            <>
              <p>The hosted version sets two cookies when you start to sign in with publik. Both are needed for the sign-in. Your browser sends them only to GPTHero, and page scripts cannot read them (httpOnly).</p>
              <ul className="list-disc pl-5">
                <li>gpthero_uid: a random ID for your browser, with a signature so that nobody can make one up. It keeps your scan history apart from other people&apos;s. It lasts 180 days.</li>
                <li>gpthero_publik: your publik sign-in record, encrypted. It holds the key that publik gave GPTHero for your account. Only GPTHero&apos;s server can open it. It lasts 180 days.</li>
                <li>gpthero_out: after a sign-out, the random IDs of your last 5 sign-outs in this browser. With it, a late answer cannot sign you in again. It lasts 180 days.</li>
              </ul>
              <p>Sign out of publik in Settings &gt; Privacy to delete the first two.</p>
            </>
          ),
        },
        { id: "use", title: "Browser storage", body: (<ul className="list-disc pl-5"><li>Local storage (kept until you clear it): the current draft of the writing studio, the last citation style that you picked, if the humanizer shows its details, your question setting, the number of texts that you scanned and the time of your last sign-in and sign-out.</li><li>Session storage (cleared when you close the tab): the scan that you see on the public scanner and on the plagiarism page, the scan that a scanned version came from, the versions of your last 5 humanizer runs, the draft of the dashboard editor, text that you typed and did not scan, plagiarism and review results, and text that one tool hands to another. &quot;Sign out of publik&quot; in Settings &gt; Privacy deletes all of this session storage in every open tab.</li></ul>) },
        { id: "no", title: "What GPTHero does not use", body: (<p>No analytics, no advertising, no cross-site tracking and no third-party cookies. The sign-in frame comes from publik; publik&apos;s own cookie policy covers it. The <Link href="/privacy-policy" className="text-ink underline">privacy policy</Link> lists where your text goes.</p>) },
        { id: "live", title: "See and clear it", body: (<CookieTable />) },
        { id: "control", title: "Your control", body: (<p>You can block or delete these records in your browser settings at any time. Without the two sign-in cookies, you must sign in with publik again.</p>) },
      ]}
    />
  );
}
