/** Goes to the text from opened details. Only below 1024px: from there on the click on the row scrolled the document already. */
export function ShowInText({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-2 flex h-8 w-fit items-center rounded-lg border border-gray-100 bg-white px-2.5 text-[13px] text-ink hover:bg-gray-50 focus-ring lg:hidden"
    >
      Show in text
    </button>
  );
}
