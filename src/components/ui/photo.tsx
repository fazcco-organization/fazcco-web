import Image from "next/image";

type PhotoProps = {
  src: string;
  alt: string;
  /** Sizing/positioning classes for the frame (aspect ratio, width, absolute...). */
  className?: string;
  /** Classes for the <img> itself (object-position, transforms). */
  imgClassName?: string;
  sizes?: string;
  priority?: boolean;
};

/** Local editorial photograph. Frame owns the aspect ratio so layout never shifts. */
export default function Photo({ src, alt, className = "", imgClassName = "", sizes = "100vw", priority }: PhotoProps) {
  const positioned = /\b(?:absolute|fixed|sticky|static)\b/.test(className);
  return (
    <div className={`${positioned ? "" : "relative "}overflow-hidden ${className}`}>
      <Image src={src} alt={alt} fill sizes={sizes} priority={priority} className={`object-cover ${imgClassName}`} />
    </div>
  );
}
