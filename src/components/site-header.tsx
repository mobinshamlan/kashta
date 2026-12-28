"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import { Menu, X } from "lucide-react";
import { LOCALE_COOKIE } from "@/lib/i18n";
import { HOME_VIEW, homeLinkClick, type HomeView } from "@/lib/home-nav";
import { useI18n } from "./locale-provider";
import { BrandMark } from "./brand-mark";

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`brand-wordmark ${className}`}>
      <BrandMark className="brand-emblem" />
      <span className="brand-lettering">
        <span lang="ar" className="brand-arabic">كشتة</span>
        <span lang="en" dir="ltr" className="brand-latin">KASHTA</span>
      </span>
    </span>
  );
}

export function LanguageSwitch({ className = "" }: { className?: string }) {
  const { locale, dict } = useI18n();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const next = locale === "ar" ? "en" : "ar";
  return (
    <button
      type="button"
      lang={next}
      aria-label={dict.nav.switchLabel}
      disabled={pending}
      onClick={() => {
        document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
        startTransition(() => router.refresh());
      }}
      className={`lang-chip ${className}`}
    >
      {/* One letter is enough to signal the other language; the accessible name says it in full. */}
      <span aria-hidden>{locale === "ar" ? "E" : "ع"}</span>
    </button>
  );
}

export function SiteHeader() {
  const { dict } = useI18n();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  // On the homepage: 0 while the landing shows, 1–4 inside the plan's steps.
  const [homeView, setHomeView] = useState<HomeView>(0);

  useEffect(() => {
    const onView = (e: Event) => setHomeView((e as CustomEvent<HomeView>).detail);
    window.addEventListener(HOME_VIEW, onView);
    return () => window.removeEventListener(HOME_VIEW, onView);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // "Plan" starts the homepage's steps; the old /plan page still answers its own links.
  const links = [
    { href: "/", label: dict.nav.nights, home: 0 as const },
    { href: "/?step=1", label: dict.nav.plan, home: 1 as const },
    { href: "/about", label: dict.nav.method },
  ];

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" && homeView === 0
      : href === "/?step=1" ? (pathname === "/" && homeView > 0) || pathname === "/plan"
        : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <header className="site-header on-dark sticky top-0 z-40" data-open={open || undefined}>
      <div className="frame flex h-16 items-center justify-between gap-6 lg:h-[4.5rem]">
        <Link href="/" onClick={(e) => homeLinkClick(e, 0)} className="inline-flex min-h-11 shrink-0 items-center" aria-label="KASHTA كشتة">
          <Wordmark />
        </Link>

        <nav aria-label={dict.nav.menu} className="hidden lg:block">
          <ul className="site-nav flex items-center gap-7">
            {links.map((l) => (
              <li key={l.href}>
                <Link
                  href={l.href}
                  onClick={(e) => l.home !== undefined && homeLinkClick(e, l.home)}
                  aria-current={isActive(l.href) ? "page" : undefined}
                  className="site-nav-link"
                >
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className="menu-btn lg:hidden"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X aria-hidden size={22} /> : <Menu aria-hidden size={22} />}
            <span className="sr-only">{open ? dict.nav.close : dict.nav.menu}</span>
          </button>
          <LanguageSwitch />
        </div>
      </div>

      <div
        id={panelId}
        hidden={!open}
        className="menu-panel lg:hidden"
      >
        <nav aria-label={dict.nav.menu}>
          <ul className="flex flex-col">
            {links.map((l) => (
              <li key={l.href}>
                <Link
                  href={l.href}
                  onClick={(e) => {
                    setOpen(false);
                    if (l.home !== undefined) homeLinkClick(e, l.home);
                  }}
                  aria-current={isActive(l.href) ? "page" : undefined}
                  className="menu-link"
                >
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
}
