import type { Metadata, Viewport } from "next";
import { Nunito } from "next/font/google";
import "./globals.css";

const nunito = Nunito({ subsets: ["latin"], weight: ["600", "700", "800"], variable: "--font-nunito" });

export const metadata: Metadata = {
  title: "Showhome — see it changed before you change it",
  description:
    "Take a photo of a room, the front of your house or your car, say what you would change, and see it before you do.",
};

export const viewport: Viewport = { themeColor: "#f4f6fb" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB" className={nunito.variable}>
      <body>{children}</body>
    </html>
  );
}
