import Butterfly from "@/components/ui/butterfly";

/** Renders the FAZCCO brand name using the centralized brand typography token. */
export function BrandWordmark({ className = "" }: { className?: string }) {
  return <span className={`font-brand font-semibold tracking-[0.04em] ${className}`}>FAZCCO</span>;
}

type BrandLogoProps = {
  orientation?: "stacked" | "horizontal";
  size?: "sm" | "md" | "lg";
  priority?: boolean;
  className?: string;
};

const sizeStyles = {
  stacked: {
    sm: { butterfly: "w-7 lg:w-8", text: "text-[13px] lg:text-[15px] tracking-[0.08em]" },
    md: { butterfly: "w-9 sm:w-10", text: "text-base sm:text-lg tracking-[0.08em]" },
    lg: { butterfly: "w-11 sm:w-12", text: "text-xl sm:text-2xl tracking-[0.08em]" },
  },
  horizontal: {
    sm: { butterfly: "w-7", text: "text-xl tracking-[0.05em]" },
    md: { butterfly: "w-8", text: "text-2xl tracking-[0.05em]" },
    lg: { butterfly: "w-9", text: "text-3xl tracking-[0.05em]" },
  },
} as const;

/**
 * Shared FAZCCO brand lockup combining the original butterfly symbol
 * with the FAZCCO wordmark rendered as text in the centralized brand font.
 */
export default function BrandLogo({
  orientation = "horizontal",
  size = "md",
  priority = false,
  className = "",
}: BrandLogoProps) {
  const styles = sizeStyles[orientation][size];

  if (orientation === "stacked") {
    return (
      <span className={`inline-flex flex-col items-center justify-center gap-0.5 leading-none ${className}`}>
        <Butterfly className={styles.butterfly} priority={priority} />
        <span className={`font-brand font-semibold leading-none ${styles.text}`}>FAZCCO</span>
      </span>
    );
  }

  return (
    <span className={`inline-flex items-center gap-2 leading-none ${className}`}>
      <Butterfly className={styles.butterfly} priority={priority} />
      <span className={`font-brand font-semibold leading-none ${styles.text}`}>FAZCCO</span>
    </span>
  );
}
