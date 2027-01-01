import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Housemate — knows where everything is, and how it works",
  description:
    "Photograph your boiler, drawers and damp patches. Housemate builds your house manual, remembers where everything is, and tells you whether a problem is serious.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <body>{children}</body>
    </html>
  );
}
