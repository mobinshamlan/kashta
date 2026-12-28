import type { Metadata } from "next";
import { Planner } from "@/components/planner";
import { getDict } from "@/lib/locale";
import { RECOMMENDABLE } from "@/lib/destinations";
import { parsePlanShareParams } from "@/lib/share-link";

export async function generateMetadata(): Promise<Metadata> {
  const { dict } = await getDict();
  return { title: dict.plan.title, description: dict.plan.lead };
}

export default async function PlanPage({ searchParams }: PageProps<"/plan">) {
  const { dict } = await getDict();
  const sp = await searchParams;
  const share = parsePlanShareParams(sp);
  const q = share.kind === "valid" ? "" : typeof sp.q === "string" ? sp.q.slice(0, 600) : "";
  const exp = share.kind === "valid"
    ? share.value.prefs.experience
    : sp.exp === "stars" || sp.exp === "kashta" ? sp.exp : undefined;
  // A night and place handed over from the homepage; only real, recommendable places count.
  const night = typeof sp.night === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.night) ? sp.night : undefined;
  const place = typeof sp.place === "string" && RECOMMENDABLE.some((d) => d.slug === sp.place) ? sp.place : undefined;

  return (
    <div className="frame plan-page pb-10">
      <header className="page-head">
        <h1 className="page-title">{dict.plan.title}</h1>
        <p className="page-sub">{dict.home.planSteps}</p>
      </header>
      {share.kind === "invalid" && <p role="alert" className="notice mb-6">{dict.plan.invalidShare}</p>}
      <Planner initialText={q} initialExperience={exp} initialShare={share.kind === "valid" ? share.value : undefined} initialNight={night && place ? night : undefined} initialPlace={night && place ? place : undefined} />
    </div>
  );
}
