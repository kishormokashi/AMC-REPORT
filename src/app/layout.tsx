import type { Metadata } from "next";
import { Sora } from "next/font/google";
import "./globals.css";

const sora = Sora({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-sora",
});

export const metadata: Metadata = {
  title: "AMC Client Vista — Hours & Maintenance Tracker",
  description: "Clean, logical AMC hours tracking, smart task parsing, and client timesheet reporting.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={sora.variable} suppressHydrationWarning>
      <body
        suppressHydrationWarning
        className="min-h-screen font-sans"
      >
        {children}
      </body>
    </html>
  );
}
