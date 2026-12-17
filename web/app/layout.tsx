import type { Metadata, Viewport } from "next";
import "./globals.css";
import { inter, jetbrainsMono } from "./fonts";
import { ToastProvider } from "@/components/ui/toast";
import { PublikProvider } from "@/components/publik/publik-provider";
import { isHosted } from "@/lib/publik/hosted";

export const metadata: Metadata = {
  title: {
    default: "GPTHero: open AI detector for text",
    template: "%s | GPTHero",
  },
  description: isHosted()
    ? "GPTHero checks whether a text was written by a person or by an AI model, sentence by sentence. Open source. Sign in with publik to use it."
    : "GPTHero checks whether a text was written by a person or by an AI model, sentence by sentence. Open source, and it runs on your own computer.",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  themeColor: "#F6F5F1",
};

// The hosted flag and the address of publik's embed.js (not secrets) go to the browser; the app token never does.
const PUBLIK_EMBED_JS = `${(process.env.PUBLIK_ORIGIN || "https://publikhq.com").replace(/\/+$/, "")}/embed.js`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const hosted = isHosted();
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen bg-paper font-sans text-ink antialiased">
        <PublikProvider hosted={hosted} embedScript={hosted ? PUBLIK_EMBED_JS : ""}>
          <ToastProvider>{children}</ToastProvider>
        </PublikProvider>
      </body>
    </html>
  );
}
