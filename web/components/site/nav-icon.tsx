import {
  AppWindow,
  BookOpen,
  CircleHelp,
  Code2,
  Eye,
  FileSearch,
  FileText,
  Fingerprint,
  GraduationCap,
  Headphones,
  Mic,
  MessageSquareText,
  Microscope,
  PenLine,
  PenTool,
  PlayCircle,
  Plug,
  ScanSearch,
  Settings2,
  UserRound,
} from "lucide-react";
import type { NavIcon as NavIconName } from "./nav";

const MAP: Record<NavIconName, typeof ScanSearch> = {
  detector: ScanSearch,
  hallucination: Fingerprint,
  plagiarism: FileSearch,
  replay: PlayCircle,
  feedback: MessageSquareText,
  grammar: PenLine,
  extension: AppWindow,
  lms: BookOpen,
  api: Code2,
  educators: GraduationCap,
  students: UserRound,
  help: Headphones,
  faq: CircleHelp,
  vision: Eye,
  live: Mic,
  writers: PenTool,
  research: Microscope,
  how: Settings2,
  integrations: Plug,
};

export function NavIcon({ name, className }: { name: NavIconName; className?: string }) {
  const Icon = MAP[name] || FileText;
  return <Icon className={className} strokeWidth={1.5} aria-hidden />;
}
