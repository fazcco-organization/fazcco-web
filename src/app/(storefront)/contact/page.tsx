import type { Metadata } from "next";
import Link from "next/link";
import { frameClass } from "@/components/layout/page-frame";
import { BrandWordmark } from "@/components/ui/brand-logo";
import Butterfly from "@/components/ui/butterfly";
import Icon from "@/components/ui/icon";
import ContactForm from "@/features/contact/contact-form";
import { getStoreProfile } from "@/features/settings/service";
import { buildGoogleMapsEmbedUrl, formatPhoneHref, formatWhatsappHref } from "@/features/settings/store-profile";
import { isContactEmailConfigured } from "@/lib/env";

export const metadata: Metadata = {
  title: "Contact us",
  description: "Questions about FAZCCO skincare, your routine or an order? Reach out to our team.",
  alternates: { canonical: "/contact" },
};

export const dynamic = "force-dynamic";

export default async function ContactPage() {
  const profile = await getStoreProfile();
  const emailConfigured = isContactEmailConfigured();
  const whatsappHref = profile.whatsapp ? formatWhatsappHref(profile.whatsapp) : null;
  const mapEmbedUrl = buildGoogleMapsEmbedUrl(profile.businessAddress);

  return (
    <div className={`${frameClass} py-12 sm:py-20`}>
      <div className="border-b border-ink/15 pb-10 sm:pb-14">
        <div className="flex items-center gap-3">
          <Butterfly className="w-7 text-gold" />
          <p className="text-sm font-semibold uppercase tracking-[.2em] text-olive">Contact</p>
        </div>
        <h1 className="mt-4 max-w-[14ch] font-display text-[clamp(2.4rem,5vw,4.8rem)] leading-none tracking-[-.045em]">
          We&apos;d love to hear from you
        </h1>
        <p className="mt-5 max-w-2xl leading-7 text-ink/85">
          Questions about a <BrandWordmark /> formula, your daily routine, or an existing order? Reach us through our published channels or send a note below.
        </p>
      </div>

      <div className="mt-10 grid items-start gap-10 lg:mt-14 lg:grid-cols-[0.95fr_1.35fr] lg:gap-16">
        <aside aria-label="Contact details and direct support" className="grid gap-8">
          <section className="border border-ink/20 bg-white/45 p-5 sm:p-7">
            <h2 className="font-display text-2xl">Direct contact</h2>
            <p className="mt-2 text-sm leading-6 text-ink/75">
              Reach our customer care team directly for order assistance, skincare guidance, or store inquiries.
            </p>
            <dl className="mt-6 space-y-5 border-t border-ink/15 pt-5 text-sm">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-[.16em] text-olive">Email</dt>
                <dd className="mt-1">
                  <a href={`mailto:${profile.supportEmail}`} className="inline-flex min-h-11 items-center font-semibold underline hover:text-olive">
                    {profile.supportEmail}
                  </a>
                </dd>
              </div>

              <div>
                <dt className="text-xs font-semibold uppercase tracking-[.16em] text-olive">Customer care</dt>
                <dd className="mt-1">
                  <a href={formatPhoneHref(profile.supportPhone)} className="inline-flex min-h-11 items-center font-semibold underline hover:text-olive">
                    {profile.supportPhone}
                  </a>
                </dd>
              </div>

              {profile.whatsapp && whatsappHref && (
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-[.16em] text-olive">WhatsApp</dt>
                  <dd className="mt-1">
                    <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold underline hover:text-olive">
                      {profile.whatsapp}
                    </a>
                  </dd>
                </div>
              )}

              {profile.supportHours && (
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-[.16em] text-olive">Support hours</dt>
                  <dd className="mt-1 leading-6">{profile.supportHours}</dd>
                </div>
              )}

              <div>
                <dt className="text-xs font-semibold uppercase tracking-[.16em] text-olive">Business address</dt>
                <dd className="mt-1 leading-6">
                  <span>{profile.businessAddress}</span>
                </dd>
                <dd className="mt-2">
                  <a
                    href={profile.googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="View FAZCCO location on Google Maps (opens in a new tab)"
                    className="inline-flex min-h-11 items-center gap-1.5 font-semibold underline hover:text-olive"
                  >
                    <span>View on Google Maps</span>
                    <Icon name="arrow" className="size-4" />
                  </a>
                </dd>
              </div>
            </dl>
          </section>

          <section className="border border-ink/20 bg-linen/70 p-5 sm:p-7">
            <h2 className="font-display text-2xl">Quick self-service</h2>
            <p className="mt-2 text-sm leading-6 text-ink/75">
              For order updates, returns, or account details, these pages are available right away:
            </p>
            <ul className="mt-4 divide-y divide-ink/15 text-sm">
              <li>
                <Link href="/track-order" className="flex min-h-11 items-center justify-between gap-3 py-2 font-semibold hover:underline">
                  <span>Track an order</span>
                  <Icon name="arrow" className="size-4" />
                </Link>
              </li>
              <li>
                <Link href="/returns-refunds" className="flex min-h-11 items-center justify-between gap-3 py-2 font-semibold hover:underline">
                  <span>Returns &amp; refunds</span>
                  <Icon name="arrow" className="size-4" />
                </Link>
              </li>
              <li>
                <Link href="/shipping-policy" className="flex min-h-11 items-center justify-between gap-3 py-2 font-semibold hover:underline">
                  <span>Shipping policy</span>
                  <Icon name="arrow" className="size-4" />
                </Link>
              </li>
              <li>
                <Link href="/account" className="flex min-h-11 items-center justify-between gap-3 py-2 font-semibold hover:underline">
                  <span>Your account</span>
                  <Icon name="arrow" className="size-4" />
                </Link>
              </li>
            </ul>
          </section>
        </aside>

        <section aria-labelledby="contact-form-heading" className="bg-linen p-5 sm:p-8 lg:p-10">
          <p className="text-xs font-semibold uppercase tracking-[.2em] text-olive">Send a note</p>
          <h2 id="contact-form-heading" className="mt-2 font-display text-3xl tracking-[-.02em]">
            Write to us
          </h2>
          <p className="mt-2 text-sm leading-6 text-ink/80">
            Share your question below. If your inquiry relates to an order, include your order number in the subject.
          </p>
          <div className="mt-6">
            <ContactForm emailConfigured={emailConfigured} />
          </div>
        </section>
      </div>

      <section aria-labelledby="find-us-heading" className="mt-14 border-t border-ink/15 pt-12 sm:mt-16 sm:pt-14">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[.2em] text-olive">Location</p>
            <h2 id="find-us-heading" className="mt-2 font-display text-3xl tracking-[-.02em] sm:text-4xl">
              Find Us
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-ink/80">
              {profile.businessAddress}
            </p>
          </div>
          <a
            href={profile.googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Get directions to ${profile.businessName} on Google Maps (opens in a new tab)`}
            className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2.5 rounded-full bg-olive px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-ink"
          >
            <span>Get Directions</span>
            <Icon name="arrow" className="size-4" />
          </a>
        </div>

        <div className="mt-6 overflow-hidden rounded-[clamp(13px,2vw,24px)] border border-ink/20 bg-linen/60">
          <iframe
            src={mapEmbedUrl}
            title={`Map showing ${profile.businessName} at ${profile.businessAddress}`}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            className="block h-[300px] w-full border-0 sm:h-[360px] lg:h-[400px]"
            allowFullScreen
          />
        </div>
      </section>
    </div>
  );
}
