import Image from "next/image";

/**
 * The original FAZCCO butterfly symbol extracted from the supplied brand logo.
 * Proportions (737x406) are preserved without distortion.
 */
export default function Butterfly({
  className = "w-8",
  priority = false,
}: {
  className?: string;
  priority?: boolean;
}) {
  return (
    <Image
      src="/images/fazcco-butterfly.png"
      alt=""
      aria-hidden="true"
      width={737}
      height={406}
      priority={priority}
      className={`block h-auto shrink-0 select-none object-contain ${className}`}
    />
  );
}
