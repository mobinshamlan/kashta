import type { Metadata, Viewport } from "next";
import { Alexandria, Readex_Pro, Reem_Kufi } from "next/font/google";
import { LocaleProvider } from "@/components/locale-provider";
import { RevealRoot } from "@/components/reveal-root";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { getDict } from "@/lib/locale";
import "./globals.css";

// Body and labels: Readex Pro. Headlines, place names and numbers: Alexandria. The wordmark only: Reem Kufi.
const readex = Readex_Pro({
  variable: "--font-readex",
  subsets: ["arabic", "latin"],
  weight: ["400", "500"],
  display: "swap",
});

const alexandria = Alexandria({
  variable: "--font-alexandria",
  subsets: ["arabic", "latin"],
  weight: ["300", "500"],
  display: "swap",
});

const reemKufi = Reem_Kufi({
  variable: "--font-reem",
  subsets: ["arabic", "latin"],
  weight: "600",
  display: "swap",
});

// Public address used for absolute share-image URLs.
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://4kashta.vercel.app";

export async function generateMetadata(): Promise<Metadata> {
  const { dict } = await getDict();
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: dict.meta.title, template: `%s · KASHTA كشتة` },
    description: dict.meta.description,
    icons: { icon: "/icon.svg", apple: "/icons/apple-touch-icon.png" },
    appleWebApp: { capable: true, title: "كشتة", statusBarStyle: "black" },
    openGraph: { type: "website", siteName: "KASHTA كشتة", title: dict.meta.title, description: dict.meta.description, url: "/" },
    twitter: { card: "summary_large_image", title: dict.meta.title, description: dict.meta.description },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b1020",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const { locale, dict } = await getDict();
  return (
    <html lang={locale} dir={locale === "ar" ? "rtl" : "ltr"} className={`${readex.variable} ${alexandria.variable} ${reemKufi.variable}`} data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        {/* Marks the page as scripted so entrance animations can hide content until it scrolls in. */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      </head>
      <body className="min-h-dvh flex flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-50 focus:rounded-full focus:bg-ink focus:px-4 focus:py-3 focus:text-sand"
        >
          {dict.nav.skip}
        </a>
        <LocaleProvider locale={locale}>
          <SiteHeader />
          <main id="main" className="flex-1">
            {children}
          </main>
          <SiteFooter />
          <RevealRoot />
        </LocaleProvider>
      </body>
    </html>
  );
}
