import Link from "next/link";
import { Code2, FileUp } from "lucide-react";
import { cn } from "@/lib/cn";
import { TextLink } from "@/components/ui/text-link";

// Only what exists in this build: file upload and the local API.
const TILES = [
  { label: "File Upload", href: "/dashboard", bg: "bg-sky-300", icon: FileUp, color: "text-blue-500" },
  { label: "API", href: "/developers", bg: "bg-gray-200", icon: Code2, color: "text-ink" },
];

/** IntegrationTiles block (ui-spec.md (c), shared). */
export function IntegrationTiles({
  title = "Use GPTHero with your files and the local API",
  allLink = true,
}: {
  title?: string;
  /** Show the "View all integrations" link (off on /integrations itself). */
  allLink?: boolean;
}) {
  return (
    <section className="container-page py-16 md:py-20">
      <h2 className="mx-auto max-w-[900px] text-center text-headline text-ink md:text-display">{title}</h2>
      <div className="mx-auto mt-6 grid max-w-[1150px] grid-cols-2 gap-3">
        {TILES.map((t) => (
          <Tile key={t.label} {...t} className="col-span-1" />
        ))}
      </div>
      {allLink ? (
        <div className="mt-4 flex justify-center">
          <TextLink href="/integrations">View all integrations</TextLink>
        </div>
      ) : null}
    </section>
  );
}

function Tile({
  label,
  href,
  bg,
  icon: Icon,
  color,
  className,
}: {
  label: string;
  href: string;
  bg: string;
  icon: typeof Code2;
  color: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "flex h-[128px] flex-col items-center justify-center gap-3 rounded-lg transition-[filter] hover:brightness-[0.97] focus-ring",
        bg,
        className,
      )}
    >
      <Icon className={cn("size-8", color)} strokeWidth={1.5} />
      <span className="text-[14px] font-medium tracking-[0.2px] text-ink">{label}</span>
    </Link>
  );
}
