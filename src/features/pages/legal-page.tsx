import type { Metadata } from "next";
import Link from "next/link";
import { PageFrame } from "@/components/layout/page-frame";
import { getLegalDoc } from "@/content/legal";
import CmsPageRenderer from "@/features/cms/components/cms-page-renderer";
import { getPublishedCmsPageBySlug } from "@/features/cms/service";
import { getStoreProfile } from "@/features/settings/service";
import { formatPhoneHref } from "@/features/settings/store-profile";

export async function legalMetadata(slug: string): Promise<Metadata> {
  const result = await getPublishedCmsPageBySlug(slug);
  if (result.status === "ok") {
    const { page } = result;
    return {
      title: page.seoTitle ?? page.title,
      description: page.seoDescription ?? page.intro ?? undefined,
      alternates: { canonical: `/${slug}` },
    };
  }

  const doc = getLegalDoc(slug);
  return {
    title: doc?.title ?? "Policy",
    alternates: { canonical: `/${slug}` },
    robots: { index: false, follow: true },
  };
}

export default async function LegalPage({ slug }: { slug: string }) {
  const [result, profile] = await Promise.all([
    getPublishedCmsPageBySlug(slug),
    getStoreProfile(),
  ]);

  if (result.status === "ok") {
    const { page } = result;
    return (
      <div className="mx-auto w-full max-w-[1440px] px-5 py-12 sm:px-10 sm:py-20 lg:px-[6%]">
        <CmsPageRenderer
          eyebrow={page.eyebrow ?? "Policies"}
          title={page.title}
          intro={page.intro}
          sections={page.sections}
          publishedAt={page.publishedAt}
        />
      </div>
    );
  }

  const fallbackMeta = getLegalDoc(slug);
  const title = fallbackMeta?.title ?? "Policy";

  return (
    <PageFrame eyebrow="Policies" title={title} narrow>
      <div className="mt-8 space-y-4 border border-ink/20 bg-linen/70 p-6 text-sm leading-7">
        <p className="font-semibold text-ink">
          This policy is currently being finalized and has not been published yet.
        </p>
        <p className="text-ink/80">
          For questions about orders, shipping, returns, or privacy, please reach out to our
          customer care team at{" "}
          <a href={`mailto:${profile.supportEmail}`} className="font-semibold underline">
            {profile.supportEmail}
          </a>{" "}
          or{" "}
          <a href={formatPhoneHref(profile.supportPhone)} className="font-semibold underline">
            {profile.supportPhone}
          </a>
          .
        </p>
        <div className="flex flex-wrap gap-4 pt-2">
          <Link href="/contact" className="font-semibold underline">
            Contact us
          </Link>
          <Link href="/products" className="font-semibold underline">
            Browse skincare
          </Link>
        </div>
      </div>
    </PageFrame>
  );
}
