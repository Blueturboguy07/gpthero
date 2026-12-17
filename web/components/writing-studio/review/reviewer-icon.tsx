import {
  BookOpen,
  Briefcase,
  Code,
  Feather,
  FileUser,
  FlaskConical,
  GraduationCap,
  Layers,
  Mail,
  Megaphone,
  MessageSquareQuote,
  Newspaper,
  Pencil,
  Scale,
  School,
  Sparkles,
  TestTube,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { Reviewer } from "@/lib/writing-studio/types";

const ICONS: Record<string, LucideIcon> = {
  mail: Mail,
  "file-user": FileUser,
  newspaper: Newspaper,
  megaphone: Megaphone,
  briefcase: Briefcase,
  code: Code,
  "graduation-cap": GraduationCap,
  "flask-conical": FlaskConical,
  feather: Feather,
  "test-tube": TestTube,
  school: School,
  scale: Scale,
  "message-square-quote": MessageSquareQuote,
  layers: Layers,
  "book-open": BookOpen,
  pencil: Pencil,
  sparkles: Sparkles,
};

const TINTS: Record<string, string> = {
  Professional: "#DCE3F5",
  Academic: "#D9E4D6",
  "Exam types": "#F4E6C8",
  Custom: "#EDE3F6",
};

/** Round tile with the reviewer's icon (GPTHero uses icons, not portraits). */
export function ReviewerIcon({ reviewer, size = 40, className }: { reviewer: Pick<Reviewer, "icon" | "category">; size?: number; className?: string }) {
  const Icon = ICONS[reviewer.icon ?? ""] ?? Sparkles;
  return (
    <span
      className={cn("flex shrink-0 items-center justify-center rounded-full text-ink", className)}
      style={{ width: size, height: size, background: TINTS[reviewer.category] ?? "#EEE" }}
      aria-hidden
    >
      <Icon style={{ width: size * 0.45, height: size * 0.45 }} strokeWidth={1.6} />
    </span>
  );
}
