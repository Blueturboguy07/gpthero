import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { StatusPage, statusButton } from "@/components/site/blocks/status-page";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <StatusPage
      title="We cannot find this page"
      text="The link is old or the address has a typo. Go back to the home page to scan a text."
      actions={
        <>
          <ButtonLink href="/" variant="blue" size="md" className={`${statusButton} bg-[#1e3fa8]! hover:bg-[#17338a]!`}>
            Go to homepage
          </ButtonLink>
          <ButtonLink href="/faq" variant="white" size="md" className={`${statusButton} text-[#1e3fa8]! ring-[#1e3fa8]!`}>
            Read the FAQ
          </ButtonLink>
        </>
      }
    />
  );
}
