// Navigation data for the header mega menus, the mobile sheet and the footer.
// Shared file (read-only for package agents). Every href is a GPTHero route.

import { BENCH, fmtCount } from "@/lib/site-pages/benchmark";

export type NavIcon =
  | "detector"
  | "hallucination"
  | "plagiarism"
  | "replay"
  | "feedback"
  | "grammar"
  | "extension"
  | "lms"
  | "api"
  | "educators"
  | "students"
  | "help"
  | "faq"
  | "vision"
  | "live"
  | "writers"
  | "research"
  | "how"
  | "integrations";

export interface NavItem {
  title: string;
  description: string;
  /** the hosted version's text, when it differs */
  hostedDescription?: string;
  href: string;
  icon: NavIcon;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export interface NavPromo {
  label: string;
  title: string;
  text: string;
  /** the hosted version's texts, when they differ */
  hostedTitle?: string;
  hostedText?: string;
  cta: string;
  href: string;
  kind: "products" | "resources";
}

export interface NavMenu {
  key: "products" | "resources";
  label: string;
  groups: NavGroup[];
  promo: NavPromo;
}

export const PRODUCTS_MENU: NavMenu = {
  key: "products",
  label: "Products",
  groups: [
    {
      label: "Scan",
      items: [
        { title: "AI Detector", description: "Sentence-level human or AI verdicts", href: "/", icon: "detector" },
        { title: "Hallucination Detector", description: "Verify references and factual claims", href: "/hallucination-detector", icon: "hallucination" },
        { title: "Plagiarism Checker", description: "Find passages copied from the web", href: "/plagiarism-checker", icon: "plagiarism" },
      ],
    },
    {
      label: "Write",
      items: [
        { title: "Writing Replay", description: "Replay how a document was written", href: "/authorship", icon: "replay" },
        { title: "Expert Feedback", description: "Rubric-based reviews of your draft", href: "/expert-feedback", icon: "feedback" },
        { title: "Grammar Check", description: "Fix grammar, spelling and clarity", href: "/grammar-check", icon: "grammar" },
      ],
    },
    {
      label: "Browser extension",
      items: [{ title: "Browser Extension (planned)", description: "Not built yet. Read the plan.", href: "/chrome-extension", icon: "extension" }],
    },
    {
      label: "Integrations",
      items: [
        { title: "Integrations", description: "API and file upload", href: "/integrations", icon: "lms" },
        { title: "API", description: "The local GPTHero engine API", hostedDescription: "The GPTHero detector API", href: "/developers", icon: "api" },
      ],
    },
  ],
  promo: {
    label: "New",
    title: "GPTHero runs on your own computer",
    text: "The detector, the scans and your documents stay on this machine. No account and no upload to a cloud service.",
    hostedTitle: "GPTHero, open source",
    hostedText: "The same open detector that people run on their own computers. Sign in with publik to use it here.",
    cta: "See the benchmark",
    href: "/research",
    kind: "products",
  },
};

export const RESOURCES_MENU: NavMenu = {
  key: "resources",
  label: "Resources",
  groups: [
    {
      label: "Learn",
      items: [
        { title: "For Educators", description: "Use detection fairly in your courses", href: "/educators", icon: "educators" },
        { title: "For Students", description: "Check your work before you submit it", href: "/students", icon: "students" },
      ],
    },
    {
      label: "Support",
      items: [
        { title: "Help", description: "Contact, setup questions and bug reports", href: "/contact-us", icon: "help" },
        { title: "FAQ", description: "Short answers about GPTHero and its limits", href: "/faq", icon: "faq" },
      ],
    },
    {
      label: "Explore",
      items: [
        { title: "Internet AI Tracker", description: "How much public text looks AI-written", href: "/ai-vision", icon: "vision" },
        { title: "Live Detection", description: "Scan speech while someone talks", href: "/live-detection", icon: "live" },
        { title: "For Writers", description: "Show readers that your words are yours", href: "/writers", icon: "writers" },
      ],
    },
    {
      label: "Research",
      items: [
        { title: "Benchmark Results", description: "Our measured accuracy, in the open", href: "/research", icon: "research" },
        { title: "How it Works", description: "An interactive look at the detector", href: "/how-it-works", icon: "how" },
        { title: "Integrations", description: "API and file upload", href: "/integrations", icon: "integrations" },
      ],
    },
  ],
  promo: {
    label: "Spotlight",
    title: "Read the open benchmark",
    text: `${fmtCount(BENCH.total)} texts from ${BENCH.models} AI models and ${BENCH.textTypes} kinds of human writing, with every number measured on this engine.`,
    cta: "See the results",
    href: "/research",
    kind: "resources",
  },
};

export const MENUS: NavMenu[] = [PRODUCTS_MENU, RESOURCES_MENU];

export const TOP_LINKS = [
  { label: "Open source", href: "/pricing" },
  { label: "Team", href: "/team" },
];

// GPTHero has no accounts: one button opens the app (the dashboard).
export const ACCOUNT_LINKS = {
  contactSales: { label: "Contact us", href: "/contact-us" },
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
      { label: "Team", href: "/team" },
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
      { label: "Help", href: "/contact-us" },
      { label: "Privacy Policy", href: "/privacy-policy" },
      { label: "Cookie Policy", href: "/cookie-policy" },
      { label: "Terms of Use", href: "/terms-of-use" },
    ],
  },
];
