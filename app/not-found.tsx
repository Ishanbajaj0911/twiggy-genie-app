import type { Metadata } from "next";
import Link from "next/link";
import { MessagePage } from "@/components/message-page";

export const metadata: Metadata = { title: "Page not found | Twiggy Genie" };

export default function NotFound() {
  return (
    <MessagePage title="This page isn't on the menu">
      <p>The link may be old or mistyped.</p>
      <Link className="button primary" href="/">Go to Twiggy Genie</Link>
    </MessagePage>
  );
}
