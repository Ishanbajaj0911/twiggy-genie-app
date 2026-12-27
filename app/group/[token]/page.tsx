import type { Metadata } from "next";
import { GroupOrder } from "@/components/group-order";

export const metadata: Metadata = { title: "Group order | Twiggy Genie", robots: { index: false }, referrer: "no-referrer" };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <GroupOrder token={(await params).token} />;
}
