"use client";
import { Button } from "@astryxdesign/core/Button";
import { useEffect } from "react";
import { MessagePage } from "@/components/message-page";

export default function ErrorPage({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <MessagePage title="Something went wrong on our side">
      <p>Your cart and orders are saved. Try loading the page again.</p>
      <Button variant="primary" label="Try again" onClick={() => location.reload()} />
    </MessagePage>
  );
}
