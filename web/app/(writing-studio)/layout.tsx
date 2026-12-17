/** Shell of the writing-studio app routes: full-height white page, no site header or footer. */
export default function WritingStudioLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-dvh bg-white">{children}</div>;
}
