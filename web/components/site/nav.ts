// Navigation data for the header, the mobile sheet and the footer.
// Shared file (read-only for package agents). An href is a GPTHero route or one of the three outside links below.

/** publik made GPTHero. */
export const PUBLIK_URL = "https://publikhq.com";
/** The source code. */
export const REPO_URL = "https://github.com/Blueturboguy07/gpthero";
/** publik's bug report form, with GPTHero selected. GPTHero has no contact form of its own. */
export const BUG_REPORT_URL = "https://publikhq.com/report?app=gpthero";

export const TOP_LINKS = [
  { label: "The repo", href: REPO_URL },
  { label: "The creator", href: PUBLIK_URL },
];

// GPTHero has no accounts: one button opens the app (the dashboard).
export const ACCOUNT_LINKS = {
  bugReport: { label: "Report a bug", href: BUG_REPORT_URL },
  audience: { label: "For educators", href: "/educators" },
  openApp: { label: "Open the app", href: "/dashboard" },
};

export interface FooterColumn {
  title: string;
  links: { label: string; href: string }[];
}

export const FOOTER_COLUMNS: FooterColumn[] = [
  {
    title: "Products",
    links: [
      { label: "AI Detector", href: "/" },
      { label: "Hallucination Detector", href: "/hallucination-detector" },
      { label: "Plagiarism Checker", href: "/plagiarism-checker" },
      { label: "Writing Replay", href: "/authorship" },
      { label: "Expert Feedback", href: "/expert-feedback" },
      { label: "Grammar Check", href: "/grammar-check" },
      { label: "Browser Extension (planned)", href: "/chrome-extension" },
      { label: "AI Vision", href: "/ai-vision" },
      { label: "Live Detection", href: "/live-detection" },
    ],
  },
  {
    title: "Resources",
    links: [
      { label: "Free and open source", href: "/pricing" },
      { label: "For Educators", href: "/educators" },
      { label: "For Students", href: "/students" },
      { label: "Benchmark Results", href: "/research" },
      { label: "How it Works", href: "/how-it-works" },
      { label: "Developers", href: "/developers" },
      { label: "For Writers", href: "/writers" },
      { label: "For Recruiters", href: "/recruiters" },
      { label: "AI Vocabulary", href: "/ai-vocabulary" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "The creator", href: PUBLIK_URL },
      { label: "Integrations", href: "/integrations" },
      { label: "Dashboard", href: "/dashboard" },
      { label: "Writing Report", href: "/writing-report" },
      { label: "Replays", href: "/replay" },
    ],
  },
  {
    title: "Help",
    links: [
      { label: "FAQ", href: "/faq" },
      { label: "Report a bug", href: BUG_REPORT_URL },
      { label: "Privacy Policy", href: "/privacy-policy" },
      { label: "Cookie Policy", href: "/cookie-policy" },
      { label: "Terms of Use", href: "/terms-of-use" },
    ],
  },
];
