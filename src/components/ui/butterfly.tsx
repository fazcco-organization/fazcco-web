export const WING_PATH = "M49 46C49 23 15 5 4 7c-6 1 8 31 26 32-17 3-7 25 7 23 8-1 12-8 12-16Z";

/** The FAZCCO butterfly mark, extracted verbatim from the original design. */
export default function Butterfly({ className }: { className?: string }) {
  return (
    <svg className={className} aria-hidden="true" viewBox="0 0 100 68" fill="currentColor">
      <path d={WING_PATH} />
      <path d={WING_PATH} transform="translate(100 0) scale(-1 1)" />
    </svg>
  );
}
