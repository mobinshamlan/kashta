"use client";

import Link from "next/link";
import { homeLinkClick } from "@/lib/home-nav";
import { useI18n } from "./locale-provider";
import { Wordmark } from "./site-header";

export function SiteFooter() {
  const { locale, dict } = useI18n();
  return (
    <footer className="site-footer on-dark">
      <div className="frame site-footer-inner">
        <div className="site-footer-brand">
          <Link href="/" onClick={(e) => homeLinkClick(e, 0)} className="inline-flex min-h-11 items-center" aria-label="KASHTA كشتة">
            <Wordmark className="brand-wordmark-footer" />
          </Link>
          <p className="small site-footer-what">{dict.home.footerWhat}</p>
        </div>
        <nav aria-label={dict.nav.footer}>
          <ul className="site-footer-nav small">
            <li>
              <Link className="site-footer-link" href="/" onClick={(e) => homeLinkClick(e, 0)}>
                {dict.nav.nights}
              </Link>
            </li>
            <li>
              <Link className="site-footer-link" href="/about">
                {dict.nav.method}
              </Link>
            </li>
            <li>
              <a className="site-footer-link" href="/about#faq">
                {locale === "ar" ? "أسئلة شائعة" : "FAQ"}
              </a>
            </li>
            <li>
              <a className="site-footer-link" href="/about#credits">
                {dict.footer.credits}
              </a>
            </li>
          </ul>
        </nav>
        <p className="footer-meta small">
          <a className="site-footer-link" href="https://open-meteo.com/" rel="noopener" target="_blank">
            <span>
              {dict.footer.weatherAttribution}{" "}
              <bdi className="whitespace-nowrap" dir="ltr">{dict.footer.weatherLicense}</bdi>
            </span>
          </a>
          <span aria-hidden>·</span>
          <a className="site-footer-link" href="/about#privacy">
            {dict.footer.privacy}
          </a>
          <span aria-hidden>·</span>
          <span className="num">2026</span>
        </p>
      </div>
    </footer>
  );
}
