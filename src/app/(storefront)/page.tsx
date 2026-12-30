import Link from "next/link";
import { BrandWordmark } from "@/components/ui/brand-logo";
import Butterfly from "@/components/ui/butterfly";
import Icon from "@/components/ui/icon";
import { buttonStyles } from "@/components/ui/button";
import Photo from "@/components/ui/photo";
import Price from "@/components/ui/price";
import { EDITORIAL_IMAGES, type EditorialImageKey } from "@/lib/editorial-images";
import AddToBagButton from "@/features/products/components/add-to-bag-button";
import ProductVisual from "@/features/products/components/product-visual";
import Shelf from "@/features/products/components/shelf";
import { getFeaturedProducts } from "@/features/products/queries";
import { defaultVariant } from "@/features/products/types";

const inset = "px-[8.3%] max-sm:px-5";
const heading = "text-[clamp(1.8rem,3.6vw,3.5rem)] font-semibold leading-[1.02] tracking-[-.03em]";
const copy = "text-sm leading-[1.6] lg:text-[15px]";

const routineTiles: { name: string; image: EditorialImageKey }[] = [
  { name: "Cleanse", image: "skincare-routine" },
  { name: "Tone", image: "cream-jar-campaign" },
  { name: "Moisturize", image: "ingredients-campaign" },
  { name: "Night care", image: "skincare-collection" },
];

export default async function HomePage() {
  const featured = await getFeaturedProducts(8);
  return (
    <div className="bg-[#eeece7] text-olive">
      <section
        aria-labelledby="hero-title"
        className="relative isolate h-[100svh] min-h-[540px] w-full overflow-hidden bg-[#75523e]"
      >
        <Photo src={EDITORIAL_IMAGES["hero-campaign"]} alt="" priority sizes="100vw" className="absolute inset-0 -z-20" imgClassName="object-cover object-[center_35%]" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-t from-[#2a190e]/55 via-transparent to-[#2a190e]/20" />
        <h1
          id="hero-title"
          className="absolute inset-x-[4%] bottom-[clamp(20px,4.5vh,48px)] text-center font-brand text-[clamp(3.5rem,17vw,20.5rem)] font-semibold uppercase leading-[0.82] tracking-[0.02em] text-[#fffaf0] drop-shadow-[0_4px_24px_rgba(32,18,10,0.45)] select-none"
        >
          FAZCCO
        </h1>
      </section>

      <section id="story" className={`${inset} grid scroll-mt-4 items-center gap-6 py-9 sm:grid-cols-[.88fr_1.12fr] sm:gap-0 sm:py-[4%]`}>
        <div className="relative z-[1] sm:pr-3">
          <h2 className={`${heading} max-w-[12ch]`}>A new philosophy of everyday skin care</h2>
          <div className={`mb-5 mt-5 max-w-[35ch] space-y-2 ${copy}`}>
            <p><BrandWordmark /> is about conscious simplicity: a collection of essentials for the steps you come back to every day.</p>
            <p>Build a routine that fits your skin and the time you have.</p>
          </div>
          <Link href="/#routine" className={buttonStyles.pill}>Discover the ritual</Link>
        </div>
        <Photo src={EDITORIAL_IMAGES["cream-jar-campaign"]} alt="Open FAZCCO moisturizer jar with its gold lid suspended above it" sizes="(min-width:640px) 50vw, 90vw" className="aspect-[1.2] w-full sm:aspect-[1.18]" imgClassName="object-center" />
      </section>

      <section aria-labelledby="care-title" className={`${inset} grid grid-cols-2 gap-3 pb-12 sm:grid-cols-3 sm:gap-[2%] sm:pb-[8%]`}>
        <Link href="/search?q=serum" className="block overflow-hidden"><Photo src={EDITORIAL_IMAGES["serum-campaign"]} alt="Explore FAZCCO Serum" sizes="(min-width:640px) 25vw, 45vw" className="aspect-[.76] h-full w-full" /></Link>
        <Link href="/search?q=face%20wash" className="block overflow-hidden"><Photo src={EDITORIAL_IMAGES["moisturizer-campaign"]} alt="Explore FAZCCO Face Wash" sizes="(min-width:640px) 25vw, 45vw" className="aspect-[.76] h-full w-full" /></Link>
        <div className="col-span-2 flex flex-col gap-4 sm:col-span-1">
          <h2 id="care-title" className={`${heading} max-w-[10ch]`}>Pure care by nature</h2>
          <p className={`max-w-[36ch] ${copy}`}>From a fresh cleanse to a final touch of moisture, these are the small steps that make up a daily skincare ritual.</p>
          <Photo src={EDITORIAL_IMAGES["skincare-collection"]} alt="FAZCCO skincare jars and bottles arranged on stone" sizes="(min-width:640px) 30vw, 90vw" className="mt-auto aspect-[1.85] w-full" />
        </div>
      </section>

      <section aria-labelledby="range-title" className={`${inset} relative isolate grid grid-cols-2 items-start gap-x-5 gap-y-7 overflow-hidden pb-14 pt-2 sm:pb-[10%]`}>
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-[4.5%] top-1/2 -z-10 -translate-y-1/2 text-[#a0a58f]">
          <svg viewBox="0 0 1080 345" className="block w-full font-editorial" fill="currentColor"><text x="0" y="288" fontSize="400" textLength="1080" lengthAdjust="spacingAndGlyphs">new</text></svg>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <h2 id="range-title" className={`${heading} max-w-[12ch]`}>All-in-one skincare routine</h2>
          <p className={`mt-3 max-w-[32ch] ${copy}`}>The essentials for day and night, brought together in one collection.</p>
        </div>
        <Photo src={EDITORIAL_IMAGES["skincare-routine"]} alt="Three FAZCCO skincare bottles in ivory, beige, and muted olive" sizes="(min-width:640px) 45vw, 90vw" className="col-span-2 aspect-[1.8] w-full sm:col-span-1 sm:w-[86%]" />
        <Photo src={EDITORIAL_IMAGES["skincare-collection"]} alt="A line of FAZCCO skincare essentials" sizes="(min-width:640px) 45vw, 90vw" className="col-span-2 aspect-[1.8] w-full sm:col-span-1 sm:mt-[19%] sm:translate-x-[17%]" />
        <div className="col-span-2 self-end sm:col-span-1 sm:ml-[19%]">
          <p className={`mb-4 max-w-[35ch] ${copy}`}>Choose the steps your routine needs, from Face Wash and Rice Water Toner to moisturizer, masks, and evening care.</p>
          <Link href="/products" className={buttonStyles.pillOutline}>View catalog</Link>
        </div>
      </section>

      <section id="ingredients" className={`${inset} relative isolate grid scroll-mt-4 items-center gap-6 overflow-hidden bg-[#633c29] py-8 text-[#fffaf0] sm:grid-cols-2 sm:gap-[4%] sm:py-[4%]`}>
        <Photo src={EDITORIAL_IMAGES["recommended-campaign"]} alt="" sizes="100vw" className="absolute inset-0 -z-20" imgClassName="scale-x-[-1] object-[center_44%]" />
        <div className="absolute inset-0 -z-10 bg-[#311a10]/55" />
        <div className="relative">
          <Photo src={EDITORIAL_IMAGES["ingredients-campaign"]} alt="FAZCCO moisturizer with a dab of cream beside it" sizes="(min-width:640px) 45vw, 90vw" className="aspect-square w-full" />
          <span className="absolute right-3 top-3 rounded-full bg-olive px-3 py-1.5 text-xs font-semibold text-white sm:right-[7%] sm:top-[6%]">Hyaluronic acid</span>
          <span className="absolute left-3 top-[32%] rounded-full bg-olive px-3 py-1.5 text-xs font-semibold text-white sm:left-[5%]">Vitamin C</span>
          <span className="absolute bottom-[14%] left-3 rounded-full bg-olive px-3 py-1.5 text-xs font-semibold text-white sm:left-[5%]">Niacinamide</span>
        </div>
        <div>
          <h2 className={`${heading} max-w-[11ch]`}>The anatomy of everyday care</h2>
          <p className={`mb-5 mt-4 max-w-[38ch] ${copy}`}>Look for retinol and hyaluronic acid in our Night Cream, and vitamin C, hyaluronic acid, and niacinamide in our Brightening Face Sheet Mask.</p>
          <Link href="/search?q=sheet%20mask" className={buttonStyles.pillLight}>Explore the sheet mask</Link>
        </div>
      </section>

      <section id="routine" className={`${inset} scroll-mt-4 pb-14 pt-10 sm:pb-[10%] sm:pt-[8%]`}>
        <h2 className="mb-9 font-editorial text-[clamp(2.5rem,10vw,9rem)] leading-[.82] tracking-[-.09em] text-[#626b55] sm:-mx-[7%] sm:mb-[11%]">
          <span className="flex items-center justify-end gap-[2%]"><Photo src={EDITORIAL_IMAGES["promotional-banner"]} alt="" sizes="30vw" className="hidden aspect-[2.8] w-[27%] sm:block" /><span className="whitespace-nowrap">Gentle care.</span></span>
          <span className="mt-2 flex items-center gap-[2%]"><span className="whitespace-nowrap">Real balance.</span><Photo src={EDITORIAL_IMAGES["ingredients-campaign"]} alt="" sizes="12vw" className="hidden aspect-square w-[10%] sm:block" /><Photo src={EDITORIAL_IMAGES["hero-campaign"]} alt="" sizes="12vw" className="hidden aspect-square w-[10%] sm:block" imgClassName="object-right" /></span>
        </h2>
        <div className="grid grid-cols-2 items-center gap-3 sm:grid-cols-3 sm:gap-[2%]">
          <h3 className={`${heading} col-span-2 max-w-[12ch] sm:col-span-1`}>A step-by-step skincare ritual</h3>
          {routineTiles.map((t) => (
            <Link key={t.name} href={`/search?q=${encodeURIComponent(t.name)}`} className="group relative flex aspect-[1.47] min-h-24 items-end overflow-hidden bg-[#ded2be] p-1.5">
              <Photo src={EDITORIAL_IMAGES[t.image]} alt="" sizes="(min-width:640px) 22vw, 45vw" className="absolute inset-0" imgClassName="motion-safe:transition-transform motion-safe:group-hover:scale-105" />
              <span className="relative flex min-h-11 w-full items-center justify-between gap-1 bg-stone/95 px-3 text-sm font-medium">{t.name}<Icon name="diagonal" className="size-4 shrink-0" /></span>
            </Link>
          ))}
          <div className="col-span-2 py-1 sm:col-span-1">
            <p className={`mb-4 max-w-[34ch] ${copy}`}>Start with the basics or add a targeted step. Explore the full range to find what fits your routine.</p>
            <Link href="/products" className={buttonStyles.pill}>View full catalog</Link>
          </div>
        </div>
      </section>

      <section id="collection" aria-labelledby="recommended-title" className="scroll-mt-4 pb-14 pl-[8.3%] max-sm:pl-0 sm:pb-[13%]">
        <div className="relative isolate overflow-hidden bg-[#62452e] py-7 text-[#fffaf0] sm:py-[5%]">
          <Photo src={EDITORIAL_IMAGES["recommended-campaign"]} alt="" sizes="100vw" className="absolute inset-0 -z-20" imgClassName="object-[right_55%]" />
          <div className="absolute inset-0 -z-10 bg-[#2e2015]/55" />
          {featured.status === "ok" && featured.data.length > 0 ? (
            <Shelf title="Recommended products" intro="A few essentials to get you started.">
              {featured.data.map((p) => {
                const v = defaultVariant(p);
                return (
                  <article key={p.id} className="flex w-[min(65vw,245px)] shrink-0 snap-start flex-col bg-stone p-2 text-ink sm:w-[29%] sm:min-w-[155px]">
                    <Link href={`/products/${p.slug}`} className="block" aria-label={p.name}><ProductVisual name={p.name} slug={p.slug} packStyle={p.packStyle} tint={p.tint} image={p.images[0]} sizes="245px" /></Link>
                    <Link href={`/products/${p.slug}`} className="mt-2 flex min-h-11 items-center text-sm font-semibold leading-tight hover:underline">{p.name}</Link>
                    <p className="mb-2 mt-auto text-sm"><Price pricePaise={v.pricePaise} salePricePaise={v.salePricePaise} /></p>
                    <AddToBagButton product={p} variantStyle="pill" className="min-h-11 px-3 py-2" compactLabel />
                  </article>
                );
              })}
            </Shelf>
          ) : (
            <div className="px-5 sm:px-[3%]">
              <h2 id="recommended-title" className={`${heading} max-w-[12ch]`}>Recommended products</h2>
              <p role={featured.status === "ok" ? undefined : "alert"} className="mt-4 text-sm">
                {featured.status === "ok" ? "New products are on their way." : "Our products can't be shown right now. Please try again shortly."}
              </p>
            </div>
          )}
        </div>
      </section>

      <section aria-label="FAZCCO philosophy" className={`${inset} relative isolate grid min-h-[210px] grid-cols-[.7fr_1.3fr] items-center gap-4 bg-[#d8cbb5] py-8 sm:min-h-0 sm:py-[6%]`}>
        <Photo src={EDITORIAL_IMAGES["promotional-banner"]} alt="" sizes="100vw" className="absolute inset-0 -z-20" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-transparent to-[#f4eade]/70" />
        <Butterfly className="mx-auto w-[72%] max-w-44 text-[#f8f3e9] drop-shadow-sm" />
        <div>
          <h2 className="text-[clamp(1.45rem,3.35vw,3.3rem)] font-medium leading-[1.01] tracking-[-.045em] text-[#242017]">Formulated with intention.<br /> Designed for real skin.</h2>
          <p className="mt-2 text-sm text-[#242017]">Everyday care, one step at a time.</p>
        </div>
      </section>
    </div>
  );
}
