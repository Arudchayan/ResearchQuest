/** The ResearchQuest mark: a page with something noted in its margin. Same drawing as public/favicon.svg. */
export function Mark({ className = "size-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <rect width="32" height="32" rx="6" fill="#0E5566" />
      <path d="M12.5 6v20" stroke="#8CC3CF" strokeWidth="1.5" />
      <path d="M16.5 10h9.5M16.5 16h9.5M16.5 22h6" stroke="#fff" strokeWidth="2.6" />
      <path d="M5.5 16h4" stroke="#FFE27A" strokeWidth="4" />
    </svg>
  );
}
