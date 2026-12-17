import { SiteHeader } from "@/components/site/header";
import { SiteFooter } from "@/components/site/footer";

/**
 * Shared marketing shell: fixed header (56px), page body on sand, footer.
 * Pages add <AnnouncementBar /> themselves when they need it.
 */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-sand">
      <SiteHeader />
      <main id="main" className="flex-1 pt-14">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
