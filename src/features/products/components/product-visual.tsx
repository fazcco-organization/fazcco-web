import { useId } from "react";
import { WING_PATH } from "@/components/ui/butterfly";
import type { PackStyle } from "@/features/products/types";
import Image from "next/image";

type Props = { name: string; slug: string; packStyle: PackStyle; tint: string; image?: { url: string; alt: string; width: number; height: number }; sizes?: string; priority?: boolean };

function labelLines(slug: string, name: string): string[] {
  if (slug === "vitamin-c-sheet-mask") return ["Vitamin C", "Brightening Sheet Mask"];
  if (name === "Retinol Night Cream") return ["Retinol", "Night Cream"];
  if (name === "Sunscreen Moisturizer") return ["Sunscreen", "Moisturizer"];
  return [name];
}

/**
 * Product visual. Uses the Cloudinary photo when one exists; otherwise renders the
 * design's own packaging illustration (ported from the original ProductArt).
 */
export default function ProductVisual({ name, slug, packStyle, tint, image, sizes = "(min-width:1024px) 25vw, 50vw", priority }: Props) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  if (image) {
    return (
      <div className="relative aspect-[320/290] w-full bg-[#e8d9c6]">
        <Image src={image.url} alt={image.alt} fill sizes={sizes} priority={priority} className="object-cover" />
      </div>
    );
  }
  const fill = (n: string) => `url(#${uid}${n})`;
  const box = packStyle === "box" || packStyle === "creamBox";
  const jar = packStyle === "jar";
  const pouch = packStyle === "sachet";
  const dropper = packStyle === "dropper";
  const label = labelLines(slug, name);
  const y = jar ? 162 : pouch ? 117 : box ? 116 : dropper ? 155 : 133;
  return (
    <svg viewBox="0 0 320 290" role="img" aria-label={`${name} packaging illustration`} className="block h-auto w-full">
      <defs>
        <linearGradient id={`${uid}bg`} x2="1" y2="1" gradientUnits="objectBoundingBox"><stop stopColor="#fbf5e8" /><stop offset="1" stopColor={tint} /></linearGradient>
        <linearGradient id={`${uid}gold`}><stop stopColor="#94601d" /><stop offset=".2" stopColor="#f4d790" /><stop offset=".43" stopColor="#b07824" /><stop offset=".66" stopColor="#f6de9c" /><stop offset="1" stopColor="#86571a" /></linearGradient>
        <linearGradient id={`${uid}glass`}><stop stopColor="#d1baa0" /><stop offset=".17" stopColor="#fcf6e9" /><stop offset=".68" stopColor="#f3e8d8" /><stop offset="1" stopColor="#ccb399" /></linearGradient>
        <filter id={`${uid}blur`}><feGaussianBlur stdDeviation="8" /></filter>
      </defs>
      <rect width="320" height="290" fill={fill("bg")} />
      <path d="M0 246 320 151v139H0Z" fill="#fff" opacity=".22" />
      <ellipse cx="174" cy="240" rx={jar || pouch ? 91 : 66} ry="13" fill="#6f5036" opacity=".33" filter={fill("blur")} />
      {box ? (
        <g>
          <path d={packStyle === "creamBox" ? "M70 92 103 81 243 88 245 228 98 238 70 220Z" : "M100 60 132 48 219 54 220 229 130 240 100 225Z"} fill="#cfb89c" />
          <path d={packStyle === "creamBox" ? "M103 81 243 88 245 228 98 238Z" : "M132 48 219 54 220 229 130 240Z"} fill="#faf3e6" />
          <path d={packStyle === "creamBox" ? "M176 85 243 88 245 169Q228 105 176 85M98 209q36 19 76 23l-76 6Z" : "M167 50 219 54 220 113Q203 67 167 50M130 207q31 19 70 25l-70 8Z"} fill={fill("gold")} />
        </g>
      ) : pouch ? (
        <g><rect x="94" y="49" width="132" height="189" rx="7" fill={fill("glass")} /><rect x="101" y="56" width="118" height="174" rx="3" fill="#fff9ed" stroke="#dfceb6" /><path d="M101 182q54 22 118-4v52H101Z" fill={fill("gold")} /></g>
      ) : jar ? (
        <g><rect x="82" y="134" width="156" height="104" rx="19" fill={fill("glass")} /><rect x="80" y="122" width="160" height="35" rx="7" fill={fill("gold")} /><ellipse cx="160" cy="124" rx="78" ry="5" fill="#ecd194" /></g>
      ) : (
        <g>
          <rect x={dropper ? 117 : 113} y={dropper ? 121 : 97} width={dropper ? 86 : 94} height={dropper ? 116 : 140} rx="13" fill={fill("glass")} />
          <rect x={dropper ? 123 : 119} y={dropper ? 100 : 78} width={dropper ? 74 : 82} height="24" rx="3" fill={fill("gold")} />
          {dropper ? <path d="M141 100V76c0-23 38-23 38 0v24Z" fill="#fff9eb" /> : <><rect x="145" y="48" width="30" height="30" fill="#f8efdf" /><path d="M144 62V48h44v8h-28v6Z" fill="#fbf6ea" /><rect x="118" y="39" width="84" height="47" rx="6" fill="#fff" fillOpacity=".24" stroke="#fff8ea" strokeWidth="2" /></>}
        </g>
      )}
      <g transform={`translate(${packStyle === "box" ? 175 : packStyle === "creamBox" ? 171 : 160} ${y})`} textAnchor="middle">
        <g transform="translate(-11 -12) scale(.22)" fill="#9a661d"><path d={WING_PATH} /><path d={WING_PATH} transform="translate(100 0) scale(-1 1)" /></g>
        <text y="18" fontFamily="Georgia,serif" fontSize="15" fill="#2b241c">FAZCCO</text>
        {label.map((line, i) => <text key={line} y={36 + 12 * i} fontFamily="Georgia,serif" fontSize="9.5" fill="#4b351c">{line}</text>)}
        <path d={`M-15 ${43 + 12 * (label.length - 1)}h30`} stroke="#ac7831" strokeWidth=".7" />
      </g>
    </svg>
  );
}
