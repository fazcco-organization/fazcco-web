import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageFrame } from "@/components/layout/page-frame";
import { getLegalDoc, type LegalDoc } from "@/content/legal";

export function legalMetadata(slug: string): Metadata {
  const doc = getLegalDoc(slug);
  return doc ? { title: doc.title, description: doc.description, alternates: { canonical: `/${slug}` } } : {};
}

export default function LegalPage({ slug }: { slug: string }) {
  const doc: LegalDoc | undefined = getLegalDoc(slug);
  if (!doc) notFound();
  return (
    <PageFrame eyebrow="Policies" title={doc.title} narrow>
      {process.env.USE_DEV_FIXTURES === "true" && (
        <p role="note" className="mt-6 border border-ink/30 bg-stone p-3 text-sm">Template text for development. Must be reviewed and completed by the store owner before launch.</p>
      )}
      <div className="mt-8 space-y-8">
        {doc.sections.map((s) => (
          <section key={s.heading}>
            <h2 className="font-display text-2xl">{s.heading}</h2>
            {s.body.map((p) => <p key={p} className="mt-3 leading-7">{p}</p>)}
          </section>
        ))}
      </div>
    </PageFrame>
  );
}
