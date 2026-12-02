import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "NexTalk — where teams talk, plan and ship",
  description:
    "NexTalk is a real-time team workspace: channels, direct messages, threads, reactions, file sharing, tasks and huddles.",
};

export const viewport: Viewport = {
  themeColor: "#0e0b14",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
