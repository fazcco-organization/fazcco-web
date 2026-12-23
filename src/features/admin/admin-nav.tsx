"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import Butterfly from "@/components/ui/butterfly";
import Icon from "@/components/ui/icon";
import { adminSections } from "./sections";

const items = [{ slug: "", label: "Dashboard" }, ...adminSections];

/** Desktop: full-height sidebar rail with sticky navigation. Mobile: top bar with a toggled menu. */
export default function AdminNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const list = (
    <ul className="grid gap-1">
      {items.map((i) => {
        const href = i.slug ? `/admin/${i.slug}` : "/admin";
        const active = pathname === href;
        return (
          <li key={href}>
            <Link href={href} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined} className={`flex min-h-11 items-center px-4 text-sm font-medium ${active ? "bg-olive text-white" : "hover:bg-ink/10"}`}>{i.label}</Link>
          </li>
        );
      })}
    </ul>
  );
  return (
    <>
      <div className="relative z-10 flex items-center justify-between border-b border-ink/15 bg-paper px-2 lg:hidden">
        <button type="button" className="grid size-11 place-items-center" aria-label={open ? "Close admin menu" : "Open admin menu"} aria-expanded={open} aria-controls="admin-mobile-nav" onClick={() => setOpen(!open)}><Icon name={open ? "close" : "menu"} /></button>
        <span className="flex items-center gap-2 font-editorial text-2xl tracking-[-.06em]"><Butterfly className="w-7 text-gold" />fazcco <span className="font-sans text-xs font-semibold uppercase tracking-widest">Admin</span></span>
        <span className="size-11" aria-hidden="true" />
        <nav id="admin-mobile-nav" aria-label="Admin" hidden={!open} className="absolute inset-x-0 top-full max-h-[calc(100dvh-3rem)] overflow-y-auto border-b border-ink/15 bg-paper p-2 shadow-lg">
          {list}
          <Link href="/" onClick={() => setOpen(false)} className="mt-2 flex min-h-11 items-center border-t border-ink/15 px-4 text-sm underline">View storefront</Link>
        </nav>
      </div>
      <aside className="hidden w-64 shrink-0 border-r border-ink/15 bg-paper lg:block">
        <div className="sticky top-0 flex max-h-dvh flex-col overflow-y-auto p-4">
          <p className="mb-6 flex items-center gap-2 px-2 font-editorial text-3xl tracking-[-.07em]"><Butterfly className="w-8 text-gold" />fazcco</p>
          <nav aria-label="Admin">{list}</nav>
          <Link href="/" className="mt-6 flex min-h-11 items-center gap-2 px-4 text-sm underline">View storefront</Link>
        </div>
      </aside>
    </>
  );
}
