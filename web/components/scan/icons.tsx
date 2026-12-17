// Small product glyphs used by the scanner and the result view (own designs).

export function DetectorRingIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} aria-hidden>
      <circle cx="8" cy="8" r="6" fill="none" stroke="#E5B92F" strokeWidth="2" strokeDasharray="13 25" strokeLinecap="round" />
      <circle cx="8" cy="8" r="6" fill="none" stroke="#38966D" strokeWidth="2" strokeDasharray="11 27" strokeDashoffset="-14" strokeLinecap="round" />
      <circle cx="8" cy="8" r="6" fill="none" stroke="#685DAE" strokeWidth="2" strokeDasharray="8 30" strokeDashoffset="-27" strokeLinecap="round" />
    </svg>
  );
}

export function SourceSpiralIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="#8F86C6" strokeWidth="1.2" strokeLinecap="round" aria-hidden>
      <circle cx="8" cy="8" r="6.5" />
      <path d="M8 3.5a4.5 4.5 0 1 1-4.5 4.5" />
      <path d="M8 5.5A2.5 2.5 0 1 1 5.5 8" />
      <circle cx="8" cy="8" r="0.6" fill="#8F86C6" />
    </svg>
  );
}

export function PlagiarismDocIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="#D4351C" strokeWidth="1.2" strokeLinejoin="round" aria-hidden>
      <path d="M4 1.5h5.5L12.5 4.5v10h-8.5z" />
      <path d="M9.5 1.5v3h3" />
      <circle cx="8" cy="9" r="1.8" />
      <path d="M9.3 10.3l1.4 1.4" strokeLinecap="round" />
    </svg>
  );
}

export function FeedbackPenIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="#1954E9" strokeWidth="1.2" strokeLinejoin="round" aria-hidden>
      <path d="M10.5 2.5l3 3-7.5 7.5H3v-3z" />
      <path d="M9 4l3 3" />
    </svg>
  );
}
