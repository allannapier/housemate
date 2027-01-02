import type { Metadata, Viewport } from "next";
import { Nunito } from "next/font/google";
import "./globals.css";

const nunito = Nunito({ subsets: ["latin"], weight: ["400", "600", "700", "800"], variable: "--font-nunito" });

export const metadata: Metadata = {
  title: "Showhome — film it as it is, show it at its best",
  description:
    "Film your home. Showhome tidies each room with AI for a listing or room tour, and shows how a new sofa, paint or extension would look.",
};

export const viewport: Viewport = { themeColor: "#f4f6fb" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB" className={nunito.variable}>
      <body>{children}</body>
    </html>
  );
}
