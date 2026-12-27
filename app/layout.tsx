import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque } from "next/font/google";
import "./globals.css";

const font = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font" });
export const metadata: Metadata = { title: "Twiggy Genie", description: "Say what you feel like eating. Genie finds it, checks it is safe for you, and asks before ordering." };
export const viewport: Viewport = { themeColor: "#2b1338" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en-IN" className={font.variable}><body>{children}</body></html>;
}
