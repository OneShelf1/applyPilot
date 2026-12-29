/** The paper plane from the logo, drawn as folded paper. Points up and to the right. */
export function Plane({ size, className }: { size: number; className?: string }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 48 48" className={className}>
      <path d="M45 3 3 20l16 7z" fill="#fff" />
      <path d="M45 3 19 27l3 16z" fill="var(--plane-fold)" />
      <path d="M45 3 22 43l7-12 11 4z" fill="#fff" />
      <path d="M45 3 19 27l3 16 4-14z" fill="var(--plane-shade)" />
    </svg>
  );
}
