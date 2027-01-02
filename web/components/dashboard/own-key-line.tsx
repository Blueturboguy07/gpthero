import { REPO_URL } from "@/components/site/nav";

/** Hosted settings only: no page takes a person's own API key, and the version on a computer needs none. */
export function OwnKeyLine() {
  return (
    <p className="mt-1.5 text-[12px] text-muted" data-testid="own-key-line">
      This website takes no API key of your own. The version that you run on your own computer needs no API key: it uses a model on your computer.{" "}
      <a href={`${REPO_URL}#run-it`} target="_blank" rel="noopener noreferrer" className="underline focus-ring">
        How to run it
      </a>
    </p>
  );
}
