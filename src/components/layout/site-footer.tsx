import Link from "next/link";
import BrandLogo, { BrandWordmark } from "@/components/ui/brand-logo";
import { footerLinks } from "@/config/site";

function Column({ title, links }: { title: string; links: readonly { href: string; label: string }[] }) {
  return (
    <nav aria-label={title}>
      <h2 className="text-xs font-semibold uppercase tracking-[.2em]">{title}</h2>
      <ul className="mt-2">
        {links.map((l) => (
          <li key={l.href}><Link href={l.href} className="inline-flex min-h-11 items-center text-sm hover:underline">{l.label}</Link></li>
        ))}
      </ul>
    </nav>
  );
}

export default function SiteFooter() {
  return (
    <footer className="bg-mist text-olive">
      <div className="mx-auto w-full max-w-[1440px] px-5 py-8 sm:px-10 sm:py-10 lg:px-[8.3%]">
        <Link href="/" aria-label="FAZCCO home" className="inline-flex min-h-11 items-center">
          <BrandLogo orientation="horizontal" size="lg" />
        </Link>
        <p className="mt-1 text-sm">Everyday skincare by <BrandWordmark />.</p>
        <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 sm:gap-x-12 lg:max-w-3xl">
          <Column title="Shop" links={footerLinks.shop} />
          <Column title="Company" links={footerLinks.company} />
          <Column title="Policies" links={footerLinks.policies} />
        </div>
        <p className="mt-8 text-xs">© {new Date().getFullYear()} <BrandWordmark />. All rights reserved.</p>
      </div>
    </footer>
  );
}
