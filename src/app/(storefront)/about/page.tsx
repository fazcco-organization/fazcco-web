import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { frameClass } from "@/components/layout/page-frame";
import { BrandWordmark } from "@/components/ui/brand-logo";
import { LinkButton } from "@/components/ui/button";
import Photo from "@/components/ui/photo";
import { getFallbackAboutPage, getPublishedCmsPageBySlug } from "@/features/cms/service";
import { EDITORIAL_IMAGES } from "@/lib/editorial-images";

export async function generateMetadata(): Promise<Metadata> {
  const result = await getPublishedCmsPageBySlug("about");
  const page =
    result.status === "ok"
      ? result.page
      : result.status === "unavailable"
        ? getFallbackAboutPage()
        : null;

  if (!page) {
    return { title: "About FAZCCO", alternates: { canonical: "/about" } };
  }

  return {
    title: page.seoTitle ?? page.title,
    description:
      page.seoDescription ??
      page.intro ??
      "FAZCCO is about conscious simplicity: essentials for the steps you come back to every day.",
    alternates: { canonical: "/about" },
  };
}

export default async function AboutPage() {
  const result = await getPublishedCmsPageBySlug("about");
  if (result.status === "not_published") {
    notFound();
  }

  const page = result.status === "ok" ? result.page : getFallbackAboutPage();

  return (
    <div className={`${frameClass} py-12 sm:py-20`}>
      <div className="grid items-center gap-8 md:grid-cols-2 lg:gap-16">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[.2em] text-olive">
            {page.eyebrow ?? (
              <>
                About <BrandWordmark />
              </>
            )}
          </p>
          <h1 className="mt-4 max-w-[12ch] font-display text-[clamp(2.2rem,5vw,4.8rem)] leading-none tracking-[-.045em]">
            {page.title}
          </h1>
          {page.intro && (
            <p className="mt-4 max-w-[40ch] leading-7 text-ink/85">{page.intro}</p>
          )}
          <div className="my-6 max-w-[44ch] space-y-4 leading-7">
            {page.sections.map((section) => (
              <section key={section.id} className="space-y-3">
                {page.sections.length > 1 && (
                  <h2 className="font-display text-xl">{section.heading}</h2>
                )}
                {section.body.map((paragraph, idx) => (
                  <p key={`${section.id}-p-${idx}`}>{paragraph}</p>
                ))}
              </section>
            ))}
          </div>
          <LinkButton href="/products">Shop the collection</LinkButton>
        </div>
        <Photo
          src={EDITORIAL_IMAGES.open}
          alt="Open FAZCCO moisturizer jar with its gold lid suspended above it"
          sizes="(min-width:768px) 50vw, 100vw"
          className="aspect-[1.12] w-full"
          imgClassName="object-[center_57%]"
        />
      </div>
    </div>
  );
}
