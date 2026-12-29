/**
 * Keeps a rule as narrow as its source. A model may quote the right fine and drop where or to what
 * it applies; these checks put the condition back, or reject an answer that widens the rule.
 */
import type { Locale } from "./types";

interface Condition {
  /** The condition in the document. */
  source: RegExp;
  /** The same condition in the question or the answer. */
  said: RegExp;
  note: Record<Locale, string>;
}

const CONDITIONS: Condition[] = [
  { source: /الغابات\s+[أا]و\s+المتنزهات|forests?\s+(?:or|and)\s+national\s+parks?/iu, said: /غاب|متنزه|\bforest|\bpark/iu, note: { ar: "هذا في الغابات أو المتنزهات الوطنية.", en: "This applies in forests or national parks." } },
  { source: /حطب\s+محلي|الحطب\s+المحلي|local\s+(?:fire)?wood/iu, said: /محلي|\blocal|\bnative/iu, note: { ar: "هذا عن الحطب المحلي (من أشجار البر).", en: "This is about local firewood (from wild trees and shrubs)." } },
  { source: /فحم\s+محلي|الفحم\s+المحلي|local\s+charcoal/iu, said: /محلي|\blocal|\bnative/iu, note: { ar: "هذا عن الفحم المحلي.", en: "This is about local charcoal." } },
  { source: /نشاط\s+تجاري/u, said: /تجار|مطعم|مطاعم|\bcommercial|\bbusiness|\brestaurant/iu, note: { ar: "هذا عن الاستخدام في نشاط تجاري.", en: "This is about use in a commercial activity." } },
  { source: /غير\s+ال[أا]ماكن\s+المخصصة/u, said: /مخصص|\bdesignated|\bassigned/iu, note: { ar: "هذا في غير الأماكن المخصصة.", en: "This is outside the designated places." } },
  { source: /دون\s+(?:ترخيص|تصريح)/u, said: /بدون|دون|غير\s+مرخص|\bwithout\b|\bunlicen|\bno\s+permit/iu, note: { ar: "هذا لمن ما عنده ترخيص.", en: "This is for doing it without a permit." } },
  { source: /لكل\s+مخيم/u, said: /لكل\s+مخيم|\b(?:per|each|every)\s+camp/iu, note: { ar: "المبلغ لكل مخيم.", en: "The amount is per camp." } },
  { source: /لكل\s+متر\s+مكعب/u, said: /متر\s+مكعب|المتر\s+المكعب|\bcubic/iu, note: { ar: "المبلغ لكل متر مكعب.", en: "The amount is per cubic metre." } },
  { source: /لكل\s+شخص/u, said: /شخص|\b(?:per|each)\s+person/iu, note: { ar: "المبلغ لكل شخص.", en: "The amount is per person." } },
  { source: /لكل\s+شجرة/u, said: /شجر|\b(?:per|each)\s+tree/iu, note: { ar: "المبلغ لكل شجرة.", en: "The amount is per tree." } },
];

const digits = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/(\d)[,٬.](?=\d{3}(?!\d))/g, "$1");
const AMOUNT_LINE = /^\d+(?:\s*(?:ر\.?\s?س\.?|ريال))?$/u;
/** Lines of a fines table that belong to the row above rather than naming a new violation. */
const ROW_DETAIL = /^(?:العقوبة|\(|جسيمة|غير\s+جسيمة|لكل|لبقية|للمركبات|يلزم|المخالفة\s+و|وإصلاح|تطبق)/u;

/** Table and section headings: whatever came before them is not part of the next row. */
const HEADING = /^(?:مخالفات\s|المخالفة$|تصنيف\s|ملاحظات$)/u;

interface FineRow { title: string; detail: string; amounts: number[] }

/** The rows of a fines table in an excerpt: the violation, its amounts, and what they are per. */
export function fineRows(content: string): FineRow[] {
  const rows: FineRow[] = [];
  let row: FineRow = { title: "", detail: "", amounts: [] };
  for (const raw of content.split("\n")) {
    const line = digits(raw.trim());
    if (!line) continue;
    if (AMOUNT_LINE.test(line)) {
      const n = Number(/\d+/.exec(line)![0]);
      if (n >= 50) row.amounts.push(n);
    } else if (HEADING.test(line)) {
      if (row.amounts.length) rows.push(row);
      row = { title: "", detail: "", amounts: [] };
    } else if (ROW_DETAIL.test(line)) row.detail += ` ${line}`;
    else {
      if (row.amounts.length) { rows.push(row); row = { title: "", detail: "", amounts: [] }; }
      // Prose or a heading above the table ends with a stop or a colon; the violation starts after it.
      row.title = /[.:]\s*$/u.test(row.title) ? line : `${row.title} ${line}`;
    }
  }
  if (row.amounts.length) rows.push(row);
  return rows;
}

const amountsIn = (text: string) =>
  [...digits(text).matchAll(/(\d+)(?=\s*(?:ريال|ر\.?\s?س|SAR|riyal))|(?:SAR|riyals?)\s*(\d+)/giu)].map((m) => Number(m[1] ?? m[2])).filter((n) => n >= 50);
const words = (text: string) => new Set((text.match(/\p{L}{3,}/gu) ?? []).map((w) => w.replace(/^(?:وال|بال|ال|لل|و|ب)(?=\p{L}{3})/u, "").replace(/[أإآ]/gu, "ا").slice(0, 4)));

/**
 * The conditions on the quoted fines that neither the question nor the answer mentions, as short
 * sentences to add. When several rows share the amounts and the wording can't tell them apart, only
 * the conditions they all share are used, so a condition is never borrowed from another rule.
 */
export function missingConditions(question: string, answer: string, cited: { content: string }[], locale: Locale): string[] {
  const amounts = [...new Set(amountsIn(answer))];
  if (!amounts.length) return [];
  const asked = words(`${question} ${answer}`);
  const rows = cited.flatMap((e) => fineRows(e.content))
    .filter((r) => amounts.every((a) => r.amounts.includes(a)))
    .map((r) => ({ text: `${r.title} ${r.detail}`, overlap: [...words(r.title)].filter((w) => asked.has(w)).length }));
  if (!rows.length) return [];
  const best = Math.max(...rows.map((r) => r.overlap));
  const top = rows.filter((r) => r.overlap === best);
  const said = `${question} ${answer}`;
  return CONDITIONS.filter((c) => top.every((r) => c.source.test(r.text)) && !c.said.test(said)).map((c) => c.note[locale]);
}

const WIDE = /(?:(?:أي|اي)\s+(?:مكان|موقع|نوع|حطب|وقت)|(?:كل|جميع)\s+(?:الأماكن|الاماكن|المواقع|الأنواع|الانواع|أنواع|انواع)|وين\s+ما|\banywhere\b|\beverywhere\b|\bany\s+(?:place|location|spot|site|type|kind|time|wood|firewood|tree)s?\b|\ball\s+(?:types|kinds|places|areas|wood|firewood)\b)/iu;
const REFUSES = /(?:(?<!\p{L})(?:لا|ما|مو|ليس|ليست|غير|ممنوع|يمنع|يحظر)(?!\p{L})|\b(?:not|no|never|cannot|can't|don't|prohibited|forbidden)\b)/iu;

/** True when the answer says "anywhere" or "any type" and the cited text has no such wording. */
export function widensRule(answer: string, cited: { content: string }[]): boolean {
  const source = cited.map((e) => e.content).join("\n");
  return answer.split(/(?<=[.!؟?،,;؛])\s+|\n/u).some((part) => {
    const wide = WIDE.exec(part);
    return Boolean(wide) && !REFUSES.test(part.slice(0, wide!.index)) && !WIDE.test(source);
  });
}
