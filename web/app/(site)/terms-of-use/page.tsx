import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/site-pages/legal-page";

export const metadata: Metadata = { title: "Terms of use" };

export default function Page() {
  return (
    <LegalPage
      title="Terms of use"
      updated="December 14, 2026"
      intro="These terms cover the use of the GPTHero software and this web app. By running or using GPTHero you agree to them."
      sections={[
        { id: "license", title: "License", body: (<p>The GPTHero code is open source under the license in the repository. The detector weights belong to the Vanguard project and keep their own license (MIT). Read both license files before you redistribute the software.</p>) },
        { id: "use", title: "Acceptable use", body: (<p>Use GPTHero for lawful purposes. Do not use it to harass a person, to break the rules of a site that you scan, or to overload a service. You are responsible for the text that you scan and for the files that you upload.</p>) },
        { id: "results", title: "Results are estimates", body: (<><p>A GPTHero score is a statistical estimate. It can be wrong in both directions. At the strict setting about 1% of human texts in our benchmark are flagged (on our benchmark, not held out: the thresholds were set on the same texts), and detection of paraphrased AI text is low.</p><p>Do not use a score as the only basis for a decision about a person, such as a grade, a job or a penalty. Read <Link href="/research" className="text-ink underline">the research</Link> first.</p></>) },
        { id: "warranty", title: "No warranty", body: (<p>The software comes as it is, with no warranty of any kind. The maintainers are not liable for loss or harm that comes from its use, to the extent that the law allows.</p>) },
        { id: "cost", title: "Cost", body: (<p>GPTHero is free. It takes no payment.</p>) },
        { id: "ip", title: "Content", body: (<p>You keep all rights to your text. GPTHero does not claim a license to it, because it does not receive it on any server of the project.</p>) },
        { id: "changes", title: "Changes and contact", body: (<p>We may update these terms. The date at the top shows the latest version. Write to us with the <a href="https://publikhq.com/report?app=gpthero" className="text-ink underline">bug report form of publik</a>.</p>) },
      ]}
    />
  );
}
