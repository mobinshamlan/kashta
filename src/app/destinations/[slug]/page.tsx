import type { Metadata } from "next";
import { approxHours } from "@/lib/i18n";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import { DestinationForecast } from "@/components/destination-forecast";
import { PermitBadge, PermitPanel } from "@/components/permit-panel";
import { DESTINATIONS, REGION, estimateDrive, getDestination } from "@/lib/destinations";
import { getDict } from "@/lib/locale";
import { PHOTOS } from "@/lib/photos";
import { tuneFromParams } from "@/lib/tune";

export function generateStaticParams() {
  return DESTINATIONS.map((d) => ({ slug: d.slug }));
}

export async function generateMetadata({ params }: PageProps<"/destinations/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const d = getDestination(slug);
  const { locale } = await getDict();
  if (!d) return {};
  return { title: d.name[locale], description: d.description[locale] };
}

export default async function DestinationPage({ params, searchParams }: PageProps<"/destinations/[slug]">) {
  const { slug } = await params;
  const sp = await searchParams;
  const d = getDestination(slug);
  if (!d) notFound();
  const { locale, dict } = await getDict();
  const photo = PHOTOS[d.photo];
  // Every photo in the library is from the Riyadh region; elsewhere it only sets the scene.
  const photoElsewhere = d.region.en !== REGION.riyadh.en;
  const night = typeof sp.night === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.night) ? sp.night : undefined;
  const exp = sp.exp === "stars" || sp.exp === "kashta" ? sp.exp : undefined;
  // "Back" points against the reading direction: right in Arabic, left in English.
  const BackIcon = locale === "ar" ? ChevronRight : ChevronLeft;
  const osm = `https://www.openstreetmap.org/?mlat=${d.lat}&mlon=${d.lon}#map=11/${d.lat}/${d.lon}`;

  // Carried plan settings (from the homepage) come back unchanged, so the plan is exactly as left.
  const carried = new URLSearchParams();
  for (const k of ["city", "group", "drive", "temp", "wind", "pri", "step"]) {
    const v = sp[k];
    if (typeof v === "string" && /^[a-z0-9.,]{1,40}$/.test(v)) carried.set(k, v);
  }
  const tune = tuneFromParams(carried);
  const drive = estimateDrive(d, tune.city);
  const group = Number(carried.get("group"));
  const back = `/?${new URLSearchParams({ ...(exp ? { mode: exp } : {}), ...(night ? { night } : {}), place: d.slug, ...Object.fromEntries(carried) }).toString()}#${carried.get("step") === "4" ? "plan" : "places"}`;

  return (
    <article className="place-page">
      {/* Where it is, how far, and the permit: the facts that decide the outing, beside a photo of the region. */}
      <header className="frame place-head">
        <div className="min-w-0">
          <nav aria-label={dict.common.back}>
            <Link className="quiet-link" href={back}>
              <BackIcon aria-hidden size={15} />{dict.detail.backToMap}
            </Link>
          </nav>
          <h1 className="page-title mt-2">{d.name[locale]}</h1>
          <p className="page-sub">{d.governorate[locale]}{locale === "ar" ? "، " : ", "}{d.region[locale]}</p>
          <dl className="place-facts-row">
            <div title={dict.common.estimateNote}>
              <dt>{dict.plan.driveFrom(dict.common.cities[tune.city])}</dt>
              <dd className="num">{approxHours(drive.hours, locale)}</dd>
            </div>
            <div>
              <dt>{dict.permit.title}</dt>
              <dd><PermitBadge status={d.permit.status} label={dict.permit.short[d.permit.status]} /></dd>
            </div>
          </dl>
          {/* The one action that can block the outing, where it's seen first; its source is in the details below. */}
          {d.permit.applyUrl && (
            <a href={d.permit.applyUrl} target="_blank" rel="noopener" className="btn-main place-apply">
              {dict.permit.apply}
              <ExternalLink aria-hidden size={16} />
            </a>
          )}
          {d.permit.status === "unverified" && <p role="note" className="notice small mt-4 max-w-[52ch]">{dict.permit.excluded}</p>}
        </div>
        <figure className="place-photo">
          <div className="place-photo-frame">
            <Image src={photo.src} alt={photo.alt[locale]} fill priority sizes="(min-width: 1024px) 36vw, 100vw" className="object-cover" />
          </div>
          <figcaption className="small">{photoElsewhere ? dict.common.photoElsewhere(d.name[locale]) : `${dict.common.photoNote}: ${photo.caption[locale]}`}</figcaption>
        </figure>
      </header>

      <section aria-labelledby="forecast-heading" className="place-forecast">
        <div className="frame">
          <h2 id="forecast-heading" className="sec-title">{dict.detail.forecast}</h2>
        </div>
        <DestinationForecast slug={d.slug} lat={d.lat} lon={d.lon} initialNight={night} initialExperience={exp} initialTune={carried.size ? { ...tune, ...(Number.isInteger(group) && group >= 1 && group <= 40 ? { groupSize: group } : {}) } : undefined} />
      </section>

      <div className="frame">
        {/* Everything else is reference: open it on purpose. */}
        <details className="disclosure place-info">
          <summary>{dict.detail.infoMore}</summary>
          <div className="disclosure-body grid gap-10 lg:grid-cols-2">
            <div>
              <p className="max-w-[56ch] text-star-2">{d.description[locale]}</p>
              <dl className="mt-6 grid gap-x-8 gap-y-4 sm:grid-cols-2">
                <div>
                  <dt className="small muted">{dict.plan.driveFrom(dict.common.cities[tune.city])}</dt>
                  <dd className="small mt-1"><bdi className="num">{drive.straightKm} {dict.common.km}</bdi> {dict.common.straightLine}. {dict.common.estimateNote}.</dd>
                </div>
                <div>
                  <dt className="small muted">{dict.detail.coordinates}</dt>
                  <dd className="num mt-1" dir="ltr" style={{ textAlign: locale === "ar" ? "right" : "left" }}><bdi>{d.lat.toFixed(4)}, {d.lon.toFixed(4)}</bdi></dd>
                </div>
                <div>
                  <dt className="small muted">{dict.detail.capacity}</dt>
                  <dd className="num mt-1">
                    {locale === "ar" ? "مخيمات" : "Camps"}: <bdi>{d.capacity.camping ?? "—"}</bdi> · {locale === "ar" ? "كرفانات" : "Caravans"}: <bdi>{d.capacity.caravans ?? "—"}</bdi>
                  </dd>
                </div>
                <div>
                  <dt className="sr-only">{dict.detail.location}</dt>
                  <dd className="flex flex-wrap gap-x-5">
                    <a className="quiet-link" href={d.officialMapUrl ?? `https://www.google.com/maps/search/?api=1&query=${d.lat},${d.lon}`} target="_blank" rel="noopener">
                      {dict.common.openMap}<ExternalLink aria-hidden size={14} />
                    </a>
                    <a className="quiet-link" href={osm} target="_blank" rel="noopener">
                      {dict.common.openOsm}<ExternalLink aria-hidden size={14} />
                    </a>
                  </dd>
                </div>
              </dl>
            </div>
            <section aria-labelledby="facts-heading">
              <h2 id="facts-heading" className="fc-sub">{dict.detail.facts}</h2>
              <ul className="flex list-disc flex-col gap-2 ps-5 text-star-2">
                {d.facts[locale].map((f) => <li key={f}>{f}</li>)}
              </ul>
              <div className="mt-8"><PermitPanel permit={d.permit} dict={dict} locale={locale} variant="quiet" /></div>
              <h3 className="fc-sub mt-8">{dict.common.sources}</h3>
              <ul className="flex flex-col">
                {d.sources.map((src) => (
                  <li key={src.url}>
                    <a className="quiet-link" href={src.url} target="_blank" rel="noopener">
                      {src.title[locale]}<ExternalLink aria-hidden size={14} />
                    </a>
                  </li>
                ))}
              </ul>
              <p className="small muted mt-6">
                {dict.common.photoNote}: {photo.caption[locale]}. {photo.creator}, {photo.license}.{" "}
                <a className="link" href={photo.page} target="_blank" rel="noopener">Wikimedia Commons</a>
              </p>
            </section>
          </div>
        </details>
      </div>
    </article>
  );
}
