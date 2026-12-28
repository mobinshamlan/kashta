import { ExternalLink } from "lucide-react";
import type { Dict } from "@/lib/i18n";
import type { Locale, Permit, PermitStatus } from "@/lib/types";

/** The permit status as a word with a quiet outline; its colour only repeats what the word says. */
export function PermitBadge({ status, label }: { status: PermitStatus; label: string }) {
  return <span className="permit-badge" data-status={status}>{label}</span>;
}

/**
 * The permit's source facts. "block": the full olive panel with the apply action. "quiet": inside a
 * reference section, where the apply action already sits at the top of the page.
 */
export function PermitPanel({ permit, dict, locale, variant = "block" }: { permit: Permit; dict: Dict; locale: Locale; variant?: "block" | "quiet" }) {
  const quiet = variant === "quiet";
  const checked = new Intl.DateTimeFormat(locale === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${permit.checkedOn}T12:00:00Z`));

  return (
    <section id="permit" aria-labelledby="permit-heading" className={quiet ? "" : "fc-panel"}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 id="permit-heading" className="fc-sub !mb-0">
          {dict.permit.title}
        </h2>
        <PermitBadge status={permit.status} label={dict.permit.short[permit.status]} />
      </div>
      <p className="mt-3 max-w-[60ch] text-star-2">{permit.notes[locale]}</p>
      <dl className="small mt-6 grid gap-x-8 gap-y-3 sm:grid-cols-[auto_1fr]">
        <dt className="muted">{dict.common.source}</dt>
        <dd>
          <a className="link inline-flex items-center gap-1.5" href={permit.sourceUrl} target="_blank" rel="noopener">
            {permit.sourceTitle[locale]}
            <ExternalLink aria-hidden size={14} />
          </a>
        </dd>
        <dt className="muted">{dict.common.checkedOn}</dt>
        <dd className="num">{checked}</dd>
      </dl>
      {permit.applyUrl && !quiet && (
        <a
          href={permit.applyUrl}
          target="_blank"
          rel="noopener"
          className="btn-main mt-6"
        >
          {dict.permit.apply}
          <ExternalLink aria-hidden size={16} />
        </a>
      )}
      <p className="small muted mt-6 max-w-[62ch]">
        {dict.permit.disclaimer} {dict.permit.noLive}
      </p>
    </section>
  );
}
