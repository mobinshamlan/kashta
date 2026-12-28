import type { Metadata } from "next";
import Link from "next/link";
import { LoneNight } from "@/components/ui";
import { getDict } from "@/lib/locale";

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getDict();
  return { title: locale === "ar" ? "الصفحة غير موجودة" : "Page not found" };
}

export default async function NotFound() {
  const { locale } = await getDict();
  const ar = locale === "ar";
  return (
    <div className="frame quiet-page">
      <LoneNight />
      <h1 className="page-title">{ar ? "ضيّعنا الطريق" : "We lost the trail"}</h1>
      <p className="page-sub">{ar ? "الصفحة اللي تدورها مو موجودة." : "The page you're looking for isn't here."}</p>
      <Link href="/plan" className="btn-main">
        {ar ? "خطّط طلعتك" : "Plan your outing"}
      </Link>
    </div>
  );
}
