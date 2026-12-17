import Link from "next/link";
import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { Spinner } from "./spinner";

/*
  Buttons (ui-spec.md section d).
  variant:
    dark      primary dark pill (#3B3A3B, hover #2A2A2A)
    gradient  near-black gradient pill used on section CTAs
    outline-green  audience pill (ring #A8CEBD, green text)
    ghost     transparent pill, hover rgba(0,0,0,.05)
    small-outline  24px outline pill
    soft      26px grey pill ("Upload files")
    green     filled brand green pill (mobile menu)
    white     white pill with a hairline border
  size: sm (32px), md (40px), lg (44px), xl (52px)
*/

export type ButtonVariant =
  | "dark"
  | "gradient"
  | "outline-green"
  | "ghost"
  | "small-outline"
  | "soft"
  | "green"
  | "white"
  | "blue";
export type ButtonSize = "xs" | "sm" | "md" | "lg" | "xl";

const base =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium select-none transition-[color,background-color,border-color,box-shadow,opacity] duration-150 ease-[cubic-bezier(.4,0,.2,1)] focus-ring disabled:pointer-events-none";

const variants: Record<ButtonVariant, string> = {
  dark: "rounded-full bg-ink text-gray-50 ring-1 ring-inset ring-ink hover:bg-gray-600 hover:ring-gray-600 active:bg-gray-600 active:ring-2 disabled:bg-gray-100 disabled:text-muted disabled:ring-gray-100",
  gradient:
    "rounded-full text-gray-50 shadow-depth2 bg-[linear-gradient(180deg,#4a494a_0%,#232223_100%)] hover:bg-[linear-gradient(180deg,#3b3a3b_0%,#141414_100%)] disabled:bg-none disabled:bg-gray-100 disabled:text-muted",
  "outline-green": "rounded-full bg-transparent text-green-500 ring-1 ring-inset ring-green-200 hover:bg-green-50",
  ghost: "rounded-full bg-transparent text-ink hover:bg-black/5 active:ring-2 active:ring-inset active:ring-muted",
  "small-outline": "rounded-full bg-transparent text-ink ring-1 ring-inset ring-black/20 hover:bg-black/5",
  soft: "rounded-full bg-gray-75/50 text-ink hover:bg-[#d1d5db]",
  green: "rounded-full bg-green-500 text-white ring-1 ring-inset ring-green-500 hover:bg-green-600",
  white: "rounded-full bg-white text-ink ring-1 ring-inset ring-hairline hover:bg-gray-50",
  blue: "rounded-full bg-blue-500 text-white hover:bg-blue-600",
};

const sizes: Record<ButtonSize, string> = {
  xs: "h-6 px-3 text-label-xs",
  sm: "h-8 px-4 text-label-sm",
  md: "h-10 px-5 text-button",
  lg: "h-11 px-5 text-button",
  xl: "h-[52px] px-6 text-button",
};

// Fixed heights for variants that ignore the size scale.
const fixedSize: Partial<Record<ButtonVariant, string>> = {
  "small-outline": "h-6 px-3 text-label-xs",
  soft: "h-[26px] px-3 text-label-xs gap-1",
};

export interface ButtonOwnProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  arrow?: boolean;
  loading?: boolean;
  icon?: ReactNode;
  className?: string;
  children?: ReactNode;
}

export function buttonClass(variant: ButtonVariant = "dark", size: ButtonSize = "md", className?: string) {
  return cn(base, variants[variant], fixedSize[variant] || sizes[size], className);
}

type ButtonProps = ButtonOwnProps & Omit<ComponentPropsWithoutRef<"button">, keyof ButtonOwnProps>;

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "dark", size = "md", arrow, loading, icon, className, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={buttonClass(variant, size, cn(loading && "disabled:bg-ink disabled:text-gray-50 disabled:opacity-85 disabled:ring-ink", className))}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {icon}
      {children}
      {loading ? <Spinner className="size-4" /> : arrow ? <ArrowRight className="size-5" strokeWidth={1.75} aria-hidden /> : null}
    </button>
  );
});

type ButtonLinkProps = ButtonOwnProps & { href: string } & Omit<ComponentPropsWithoutRef<"a">, keyof ButtonOwnProps | "href">;

export function ButtonLink({ variant = "dark", size = "md", arrow, icon, className, children, href, ...rest }: ButtonLinkProps) {
  return (
    <Link href={href} className={buttonClass(variant, size, className)} {...rest}>
      {icon}
      {children}
      {arrow ? <ArrowRight className="size-5" strokeWidth={1.75} aria-hidden /> : null}
    </Link>
  );
}
