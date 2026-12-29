/** The fixed name of a page for a report: a route of the app, never an id. */
export function pageName(path: string): string {
  const name = path.replace(/^(\/dashboard\/scans|\/replay)\/[^/]+/, "$1/item");
  return ROUTES.includes(name) ? name : "other";
}

/** A page that can show the onboarding step: the dashboard and the two scan pages. */
export function isStepPage(path: string): boolean {
  return /^\/(dashboard|scan|plagiarism-checker\/scan)(\/|$)/.test(path);
}

const ROUTES = [
  "/",
  "/ai-vision", "/ai-vocabulary", "/ai-vocabulary/editor", "/authorship", "/authorship/write", "/chrome-extension",
  "/cookie-policy", "/developers", "/educators", "/expert-feedback", "/expert-feedback/grade", "/expert-feedback/review",
  "/faq", "/grammar-check", "/grammar-check/editor", "/how-it-works", "/humanizer", "/integrations", "/live-detection",
  "/plagiarism-checker", "/plagiarism-checker/scan", "/pricing", "/privacy-policy", "/recruiters", "/replay",
  "/replay/item", "/research", "/scan", "/students", "/terms-of-use", "/writers", "/writing-report",
  "/dashboard", "/dashboard/scans", "/dashboard/scans/item", "/dashboard/scans/item/report",
  "/dashboard/settings", "/dashboard/settings/account", "/dashboard/settings/privacy",
  "/dashboard/settings/subscription", "/dashboard/settings/usage",
];
