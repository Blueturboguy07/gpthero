"use client";

import { useEffect } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { StatusPage, statusButton } from "@/components/site/blocks/status-page";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <StatusPage
      title="Something went wrong"
      text="This page stopped with an error. Try again, or go back to the home page."
      actions={
        <>
          <Button variant="blue" size="md" className={`${statusButton} bg-[#1e3fa8]! hover:bg-[#17338a]!`} onClick={reset}>
            Try again
          </Button>
          <ButtonLink href="/" variant="white" size="md" className={`${statusButton} text-[#1e3fa8]! ring-[#1e3fa8]!`}>
            Go to homepage
          </ButtonLink>
        </>
      }
    />
  );
}
