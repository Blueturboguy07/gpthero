import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { HostedText } from "@/components/publik/publik-provider";

/**
 * Announcement bar under the header (44px desktop, 2 lines below 640px).
 * Show it on the home page and the main product pages.
 */
export function AnnouncementBar({
  message = (
    <>
      Meet <span className="font-semibold">GPTHero 0.1</span>, <HostedText local="the open AI detector that runs locally" hosted="the open AI detector" />
    </>
  ),
  linkLabel = "See the results",
  href = "/research",
}: {
  message?: React.ReactNode;
  linkLabel?: string;
  href?: string;
}) {
  return (
    <div className="bg-[linear-gradient(to_bottom_right,#E3EFEA,#D1E5DC)] px-4 py-2.5">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-center gap-x-3 gap-y-0 text-center">
        <span className="hidden rounded-full bg-white px-2 py-0.5 text-label-xs text-ink sm:inline-flex">New</span>
        <p className="text-body-md text-ink">{message}</p>
        <Link
          href={href}
          className="group inline-flex items-center gap-1 text-[14px] font-semibold leading-6 text-green-500 underline underline-offset-2 hover:opacity-80"
        >
          {linkLabel}
          <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" strokeWidth={2} aria-hidden />
        </Link>
      </div>
    </div>
  );
}
