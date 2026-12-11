import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "PaySplit", template: "%s · PaySplit" },
  description: "Split your salary automatically into savings and transfers.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-NG">
      <body>{children}</body>
    </html>
  );
}
