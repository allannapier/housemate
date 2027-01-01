import type { Metadata, Viewport } from "next";
import { Nunito } from "next/font/google";
import "./globals.css";

const nunito = Nunito({ subsets: ["latin"], weight: ["400", "600", "700", "800"], variable: "--font-nunito" });

export const metadata: Metadata = {
  title: "Housemate — snap it now, find it later",
  description:
    "Photograph a drawer, the boiler or the fuse box. Housemate reads the photo and remembers what’s there.",
};

export const viewport: Viewport = { themeColor: "#f4f6fb" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB" className={nunito.variable}>
      <body>{children}</body>
    </html>
  );
}
