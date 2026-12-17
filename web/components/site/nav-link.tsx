import Link from "next/link";
import type { ComponentProps } from "react";

/** A link from the navigation data: an outside address opens in a new tab, a GPTHero route stays in the app. */
export function NavLink({ href, children, ...rest }: Omit<ComponentProps<"a">, "href"> & { href: string }) {
  if (/^https?:\/\//.test(href)) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" {...rest}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} {...rest}>
      {children}
    </Link>
  );
}
