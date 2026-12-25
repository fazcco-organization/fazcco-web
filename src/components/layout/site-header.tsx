"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import Icon from "@/components/ui/icon";
import { navLinks } from "@/config/site";
import { useBag } from "@/features/cart/bag-context";

export default function SiteHeader() {
  const pathname = usePathname();
  const isHome = pathname === "/";
  const [menuOpen, setMenuOpen] = useState(false);
  const { count, openDrawer, hydrated } = useBag();

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const iconBtn = "grid size-11 place-items-center";
  const showCount = hydrated && count > 0;

  return (
    <header
      className={
        isHome
          ? "absolute inset-x-3 top-[clamp(12px,2.9vw,44px)] z-20 rounded-[clamp(13px,2vw,29px)] border border-white/40 bg-[#47352b]/55 text-[#fffaf0] backdrop-blur-md sm:inset-x-[8.3%]"
          : "relative z-20 border-b border-ink/10 bg-paper"
      }
    >
      <div
        className={`grid grid-cols-[1fr_auto_1fr] items-center gap-1 ${
          isHome ? "min-h-[clamp(52px,7.5vw,108px)] px-[2.5%] max-sm:px-1" : "mx-auto min-h-[76px] w-full max-w-[1440px] px-2 sm:px-8 lg:px-[5%]"
        }`}
      >
        <div className="flex items-center">
          <button type="button" className={`${iconBtn} md:hidden`} aria-label={menuOpen ? "Close menu" : "Open menu"} aria-controls="mobile-nav" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
            <Icon name={menuOpen ? "close" : "menu"} />
          </button>
          <Link href="/" aria-label="FAZCCO home" className="hidden min-h-11 items-center md:inline-flex">
            <Image
              src={isHome ? "/images/fazcco-logo-light.png" : "/images/fazcco-logo-dark.png"}
              alt="FAZCCO"
              width={561}
              height={272}
              priority
              className="h-10 w-auto object-contain lg:h-11"
            />
          </Link>
        </div>
        <nav aria-label="Main navigation" className="hidden items-center gap-3 text-sm font-medium md:flex lg:gap-7">
          {navLinks.map((l) => (
            <Link key={l.href} href={l.href} className="inline-flex min-h-11 shrink-0 items-center hover:underline" aria-current={pathname === l.href ? "page" : undefined}>{l.label}</Link>
          ))}
        </nav>
        <Link href="/" aria-label="FAZCCO home" className="inline-flex min-h-11 items-center justify-center md:hidden">
          <Image
            src={isHome ? "/images/fazcco-logo-light.png" : "/images/fazcco-logo-dark.png"}
            alt="FAZCCO"
            width={561}
            height={272}
            priority
            className="h-9 w-auto object-contain"
          />
        </Link>
        <div className="flex items-center justify-self-end">
          <Link href="/search" aria-label="Search products" className={iconBtn}><Icon name="search" className="size-5" /></Link>
          <Link href="/account" aria-label="Your account" className={`${iconBtn} max-[359px]:hidden`}><Icon name="user" className="size-5" /></Link>
          <button type="button" onClick={openDrawer} className={`${iconBtn} relative`} aria-label={`Open bag, ${showCount ? count : 0} ${count === 1 ? "item" : "items"}`}>
            <Icon name="bag" className="size-6" />
            {showCount && <span className="absolute right-0 top-0 grid min-h-5 min-w-5 place-items-center rounded-full bg-[#eee8da] px-1 text-xs font-semibold text-olive">{count}</span>}
          </button>
        </div>
      </div>
      <nav id="mobile-nav" aria-label="Mobile navigation" hidden={!menuOpen} className="absolute top-[calc(100%+5px)] w-full rounded-xl border border-ink/15 bg-paper px-5 py-2 text-olive shadow-lg md:hidden">
        {[...navLinks, { href: "/account", label: "Your account" }, { href: "/track-order", label: "Track an order" }].map((l) => (
          <Link key={l.href} href={l.href} onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center">{l.label}</Link>
        ))}
      </nav>
    </header>
  );
}
