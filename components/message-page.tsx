import type { ReactNode } from "react";
import { Brand } from "./icons";

/** A whole page with one message, for missing pages and errors. */
export function MessagePage({ title, children }: { title: string; children: ReactNode }) {
  return <main className="message-page"><Brand /><h1>{title}</h1>{children}</main>;
}
