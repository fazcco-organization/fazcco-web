import Link from "next/link";
import Butterfly from "@/components/ui/butterfly";
import { buttonStyles } from "@/components/ui/button";
import Icon from "@/components/ui/icon";
import Photo from "@/components/ui/photo";
import Price from "@/components/ui/price";
import type { HomeSection } from "@/features/cms/site-config";
import AddToBagButton from "@/features/products/components/add-to-bag-button";
import ProductVisual from "@/features/products/components/product-visual";
import Shelf from "@/features/products/components/shelf";
import { defaultVariant, type Product } from "@/features/products/types";

export type FeaturedProductsResult =
  | { status: "ok"; data: Product[] }
  | { status: "unavailable" | "error" };

const inset = "px-[8.3%] max-sm:px-5";
const heading = "text-[clamp(1.8rem,3.6vw,3.5rem)] font-semibold leading-[1.02] tracking-[-.03em]";
const copy = "text-sm leading-[1.6] lg:text-[15px]";

export type HomeSectionsRendererProps = {
  sections: HomeSection[];
  featured: FeaturedProductsResult;
  isPreview?: boolean;
};

export default function HomeSectionsRenderer({
  sections,
  featured,
  isPreview = false,
}: HomeSectionsRendererProps) {
  const activeSections = [...sections]
    .filter((s) => s.enabled)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <div className="bg-[#eeece7] text-olive">
      {activeSections.map((section) => {
        switch (section.type) {
          case "hero":
            return (
              <section
                key={section.id}
                aria-labelledby="hero-title"
                className="relative isolate h-[100svh] min-h-[540px] w-full overflow-hidden bg-[#75523e]"
              >
                <Photo
                  src={section.imageUrl}
                  alt={section.imageAlt}
                  priority={!isPreview}
                  sizes="100vw"
                  className="absolute inset-0 -z-20"
                  imgClassName="object-cover object-[center_35%]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-t from-[#2a190e]/55 via-transparent to-[#2a190e]/20"
                />
                <h1
                  id="hero-title"
                  className="absolute inset-x-[4%] bottom-[clamp(20px,4.5vh,48px)] text-center font-brand text-[clamp(3.5rem,17vw,20.5rem)] font-semibold uppercase leading-[0.82] tracking-[0.02em] text-[#fffaf0] drop-shadow-[0_4px_24px_rgba(32,18,10,0.45)] select-none"
                >
                  {section.title}
                </h1>
              </section>
            );

          case "story":
            return (
              <section
                key={section.id}
                id="story"
                className={`${inset} grid scroll-mt-4 items-center gap-6 py-9 sm:grid-cols-[.88fr_1.12fr] sm:gap-0 sm:py-[4%]`}
              >
                <div className="relative z-[1] sm:pr-3">
                  <h2 className={`${heading} max-w-[12ch]`}>{section.heading}</h2>
                  <div className={`mb-5 mt-5 max-w-[35ch] space-y-2 ${copy}`}>
                    {section.paragraphs.map((p, idx) => (
                      <p key={`story-p-${idx}`}>{p}</p>
                    ))}
                  </div>
                  <Link href={section.ctaHref} className={buttonStyles.pill}>
                    {section.ctaLabel}
                  </Link>
                </div>
                <Photo
                  src={section.imageUrl}
                  alt={section.imageAlt}
                  sizes="(min-width:640px) 50vw, 90vw"
                  className="aspect-[1.2] w-full sm:aspect-[1.18]"
                  imgClassName="object-center"
                />
              </section>
            );

          case "care":
            return (
              <section
                key={section.id}
                aria-labelledby="care-title"
                className={`${inset} grid grid-cols-2 gap-3 pb-12 sm:grid-cols-3 sm:gap-[2%] sm:pb-[8%]`}
              >
                {section.leftTiles.map((tile, idx) => (
                  <Link key={`care-tile-${idx}`} href={tile.href} className="block overflow-hidden">
                    <Photo
                      src={tile.imageUrl}
                      alt={tile.imageAlt}
                      sizes="(min-width:640px) 25vw, 45vw"
                      className="aspect-[.76] h-full w-full"
                    />
                  </Link>
                ))}
                <div className="col-span-2 flex flex-col gap-4 sm:col-span-1">
                  <h2 id="care-title" className={`${heading} max-w-[10ch]`}>
                    {section.heading}
                  </h2>
                  <p className={`max-w-[36ch] ${copy}`}>{section.description}</p>
                  <Photo
                    src={section.bottomImageUrl}
                    alt={section.bottomImageAlt}
                    sizes="(min-width:640px) 30vw, 90vw"
                    className="mt-auto aspect-[1.85] w-full"
                  />
                </div>
              </section>
            );

          case "range":
            return (
              <section
                key={section.id}
                aria-labelledby="range-title"
                className={`${inset} relative isolate grid grid-cols-2 items-start gap-x-5 gap-y-7 overflow-hidden pb-14 pt-2 sm:pb-[10%]`}
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-[4.5%] top-1/2 -z-10 -translate-y-1/2 text-[#a0a58f]"
                >
                  <svg viewBox="0 0 1080 345" className="block w-full font-editorial" fill="currentColor">
                    <text x="0" y="288" fontSize="400" textLength="1080" lengthAdjust="spacingAndGlyphs">
                      {section.watermarkText}
                    </text>
                  </svg>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <h2 id="range-title" className={`${heading} max-w-[12ch]`}>
                    {section.heading}
                  </h2>
                  <p className={`mt-3 max-w-[32ch] ${copy}`}>{section.subtitle}</p>
                </div>
                <Photo
                  src={section.primaryImageUrl}
                  alt={section.primaryImageAlt}
                  sizes="(min-width:640px) 45vw, 90vw"
                  className="col-span-2 aspect-[1.8] w-full sm:col-span-1 sm:w-[86%]"
                />
                <Photo
                  src={section.secondaryImageUrl}
                  alt={section.secondaryImageAlt}
                  sizes="(min-width:640px) 45vw, 90vw"
                  className="col-span-2 aspect-[1.8] w-full sm:col-span-1 sm:mt-[19%] sm:translate-x-[17%]"
                />
                <div className="col-span-2 self-end sm:col-span-1 sm:ml-[19%]">
                  <p className={`mb-4 max-w-[35ch] ${copy}`}>{section.description}</p>
                  <Link href={section.ctaHref} className={buttonStyles.pillOutline}>
                    {section.ctaLabel}
                  </Link>
                </div>
              </section>
            );

          case "ingredients":
            return (
              <section
                key={section.id}
                id="ingredients"
                className={`${inset} relative isolate grid scroll-mt-4 items-center gap-6 overflow-hidden bg-[#633c29] py-8 text-[#fffaf0] sm:grid-cols-2 sm:gap-[4%] sm:py-[4%]`}
              >
                <Photo
                  src={section.backgroundImageUrl}
                  alt=""
                  sizes="100vw"
                  className="absolute inset-0 -z-20"
                  imgClassName="scale-x-[-1] object-[center_44%]"
                />
                <div className="absolute inset-0 -z-10 bg-[#311a10]/55" />
                <div className="relative">
                  <Photo
                    src={section.foregroundImageUrl}
                    alt={section.foregroundImageAlt}
                    sizes="(min-width:640px) 45vw, 90vw"
                    className="aspect-square w-full"
                  />
                  {section.badges[0] && (
                    <span className="absolute right-3 top-3 rounded-full bg-olive px-3 py-1.5 text-xs font-semibold text-white sm:right-[7%] sm:top-[6%]">
                      {section.badges[0]}
                    </span>
                  )}
                  {section.badges[1] && (
                    <span className="absolute left-3 top-[32%] rounded-full bg-olive px-3 py-1.5 text-xs font-semibold text-white sm:left-[5%]">
                      {section.badges[1]}
                    </span>
                  )}
                  {section.badges[2] && (
                    <span className="absolute bottom-[14%] left-3 rounded-full bg-olive px-3 py-1.5 text-xs font-semibold text-white sm:left-[5%]">
                      {section.badges[2]}
                    </span>
                  )}
                </div>
                <div>
                  <h2 className={`${heading} max-w-[11ch]`}>{section.heading}</h2>
                  <p className={`mb-5 mt-4 max-w-[38ch] ${copy}`}>{section.description}</p>
                  <Link href={section.ctaHref} className={buttonStyles.pillLight}>
                    {section.ctaLabel}
                  </Link>
                </div>
              </section>
            );

          case "routine":
            return (
              <section
                key={section.id}
                id="routine"
                className={`${inset} scroll-mt-4 pb-14 pt-10 sm:pb-[10%] sm:pt-[8%]`}
              >
                <h2 className="mb-9 font-editorial text-[clamp(2.5rem,10vw,9rem)] leading-[.82] tracking-[-.09em] text-[#626b55] sm:-mx-[7%] sm:mb-[11%]">
                  <span className="flex items-center justify-end gap-[2%]">
                    <Photo
                      src={section.editorialImages[0]!}
                      alt=""
                      sizes="30vw"
                      className="hidden aspect-[2.8] w-[27%] sm:block"
                    />
                    <span className="whitespace-nowrap">{section.editorialLine1}</span>
                  </span>
                  <span className="mt-2 flex items-center gap-[2%]">
                    <span className="whitespace-nowrap">{section.editorialLine2}</span>
                    <Photo
                      src={section.editorialImages[1]!}
                      alt=""
                      sizes="12vw"
                      className="hidden aspect-square w-[10%] sm:block"
                    />
                    <Photo
                      src={section.editorialImages[2]!}
                      alt=""
                      sizes="12vw"
                      className="hidden aspect-square w-[10%] sm:block"
                      imgClassName="object-right"
                    />
                  </span>
                </h2>
                <div className="grid grid-cols-2 items-center gap-3 sm:grid-cols-3 sm:gap-[2%]">
                  <h3 className={`${heading} col-span-2 max-w-[12ch] sm:col-span-1`}>
                    {section.heading}
                  </h3>
                  {section.tiles.map((t) => (
                    <Link
                      key={`${t.name}-${t.href}`}
                      href={t.href}
                      className="group relative flex aspect-[1.47] min-h-24 items-end overflow-hidden bg-[#ded2be] p-1.5"
                    >
                      <Photo
                        src={t.imageUrl}
                        alt=""
                        sizes="(min-width:640px) 22vw, 45vw"
                        className="absolute inset-0"
                        imgClassName="motion-safe:transition-transform motion-safe:group-hover:scale-105"
                      />
                      <span className="relative flex min-h-11 w-full items-center justify-between gap-1 bg-stone/95 px-3 text-sm font-medium">
                        {t.name}
                        <Icon name="diagonal" className="size-4 shrink-0" />
                      </span>
                    </Link>
                  ))}
                  <div className="col-span-2 py-1 sm:col-span-1">
                    <p className={`mb-4 max-w-[34ch] ${copy}`}>{section.description}</p>
                    <Link href={section.ctaHref} className={buttonStyles.pill}>
                      {section.ctaLabel}
                    </Link>
                  </div>
                </div>
              </section>
            );

          case "recommended": {
            const items =
              featured.status === "ok" ? featured.data.slice(0, section.maxItems) : [];
            return (
              <section
                key={section.id}
                id="collection"
                aria-labelledby="recommended-title"
                className="scroll-mt-4 pb-14 pl-[8.3%] max-sm:pl-0 sm:pb-[13%]"
              >
                <div className="relative isolate overflow-hidden bg-[#62452e] py-7 text-[#fffaf0] sm:py-[5%]">
                  <Photo
                    src={section.backgroundImageUrl}
                    alt=""
                    sizes="100vw"
                    className="absolute inset-0 -z-20"
                    imgClassName="object-[right_55%]"
                  />
                  <div className="absolute inset-0 -z-10 bg-[#2e2015]/55" />
                  {featured.status === "ok" && items.length > 0 ? (
                    <Shelf title={section.title} intro={section.intro}>
                      {items.map((p) => {
                        const v = defaultVariant(p);
                        return (
                          <article
                            key={p.id}
                            className="flex w-[min(65vw,245px)] shrink-0 snap-start flex-col bg-stone p-2 text-ink sm:w-[29%] sm:min-w-[155px]"
                          >
                            <Link href={`/products/${p.slug}`} className="block" aria-label={p.name}>
                              <ProductVisual
                                name={p.name}
                                slug={p.slug}
                                packStyle={p.packStyle}
                                tint={p.tint}
                                image={p.images[0]}
                                sizes="245px"
                              />
                            </Link>
                            <Link
                              href={`/products/${p.slug}`}
                              className="mt-2 flex min-h-11 items-center text-sm font-semibold leading-tight hover:underline"
                            >
                              {p.name}
                            </Link>
                            <p className="mb-2 mt-auto text-sm">
                              <Price pricePaise={v.pricePaise} salePricePaise={v.salePricePaise} />
                            </p>
                            <AddToBagButton
                              product={p}
                              variantStyle="pill"
                              className="min-h-11 px-3 py-2"
                              compactLabel
                            />
                          </article>
                        );
                      })}
                    </Shelf>
                  ) : (
                    <div className="px-5 sm:px-[3%]">
                      <h2 id="recommended-title" className={`${heading} max-w-[12ch]`}>
                        {section.title}
                      </h2>
                      <p role={featured.status === "ok" ? undefined : "alert"} className="mt-4 text-sm">
                        {featured.status === "ok"
                          ? "New products are on their way."
                          : "Our products can't be shown right now. Please try again shortly."}
                      </p>
                    </div>
                  )}
                </div>
              </section>
            );
          }

          case "philosophy":
            return (
              <section
                key={section.id}
                aria-label="FAZCCO philosophy"
                className={`${inset} relative isolate grid min-h-[210px] grid-cols-[.7fr_1.3fr] items-center gap-4 bg-[#d8cbb5] py-8 sm:min-h-0 sm:py-[6%]`}
              >
                <Photo
                  src={section.backgroundImageUrl}
                  alt=""
                  sizes="100vw"
                  className="absolute inset-0 -z-20"
                />
                <div className="absolute inset-0 -z-10 bg-gradient-to-r from-transparent to-[#f4eade]/70" />
                <Butterfly className="mx-auto w-[72%] max-w-44 text-[#f8f3e9] drop-shadow-sm" />
                <div>
                  <h2 className="text-[clamp(1.45rem,3.35vw,3.3rem)] font-medium leading-[1.01] tracking-[-.045em] text-[#242017]">
                    {section.heading}
                  </h2>
                  <p className="mt-2 text-sm text-[#242017]">{section.subtitle}</p>
                </div>
              </section>
            );
        }
      })}
    </div>
  );
}
