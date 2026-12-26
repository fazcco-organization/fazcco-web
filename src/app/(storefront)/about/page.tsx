import type { Metadata } from "next";
import { BrandWordmark } from "@/components/ui/brand-logo";
import { LinkButton } from "@/components/ui/button";
import Photo from "@/components/ui/photo";
import { frameClass } from "@/components/layout/page-frame";
import { EDITORIAL_IMAGES } from "@/lib/editorial-images";

export const metadata: Metadata = { title: "About FAZCCO", description: "FAZCCO is about conscious simplicity: essentials for the steps you come back to every day.", alternates: { canonical: "/about" } };

export default function AboutPage() {
  return (
    <div className={`${frameClass} py-12 sm:py-20`}>
      <div className="grid items-center gap-8 md:grid-cols-2 lg:gap-16">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[.2em] text-olive">About <BrandWordmark /></p>
          <h1 className="mt-4 max-w-[12ch] font-display text-[clamp(2.2rem,5vw,4.8rem)] leading-none tracking-[-.045em]">Formulated with intention</h1>
          <div className="my-6 max-w-[40ch] space-y-3 leading-7">
            <p><BrandWordmark /> is about conscious simplicity: a collection of essentials for the steps you come back to every day.</p>
            <p>Build a routine that fits your skin and the time you have, from a fresh cleanse to a final touch of moisture.</p>
          </div>
          <LinkButton href="/products">Shop the collection</LinkButton>
        </div>
        <Photo src={EDITORIAL_IMAGES.open} alt="Open FAZCCO moisturizer jar with its gold lid suspended above it" sizes="(min-width:768px) 50vw, 100vw" className="aspect-[1.12] w-full" imgClassName="object-[center_57%]" />
      </div>
    </div>
  );
}
