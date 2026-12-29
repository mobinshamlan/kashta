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
/** Words that forbid. What follows them ("you can't light a fire anywhere") narrows rather than widens. */
const REFUSES = /(?:(?<!\p{L})(?:لا|ما|مو|ليس|ليست|ممنوع|يمنع|يحظر|محظور)(?!\p{L})|\b(?:not|never|cannot|can't|don't|mustn't|isn't|aren't|prohibited|forbidden|banned|illegal)(?!\p{L}))/giu;
/** Words that allow. After the last refusal they turn the sentence back into a permission. */
const ALLOWS = /(?:(?<!\p{L})(?:تقدر|يمكنك|مسموح|يسمح|يجوز|عادي)(?!\p{L})|\b(?:can|may|allowed|permitted|free\s+to|fine\s+to|okay|ok)\b)/iu;
const FORBIDDING = "(?:prohibited|forbidden|banned|illegal|against\\s+the\\s+(?:law|rules)|restricted)";
/** "Not prohibited", «غير ممنوع»: a permission in disguise. Documents that only state rules never say it. */
const NOT_FORBIDDEN = new RegExp(`(?:(?<!\\p{L})(?:غير|مو|مب|ليس|ليست|لا|ما|ماهو|مهب)\\s+(?:هو\\s+|هي\\s+)?(?:ممنوع[ةه]?|محظور[ةه]?|يمنع|تمنع|يحظر|مخالف[ةه]?)|(?:ما\\s+فيه|لا\\s+يوجد|ما\\s+في)\\s+(?:منع|حظر|مانع)|\\b(?:not|never|isn't|aren't|no\\s+longer)\\s+(?:\\w+\\s+)?${FORBIDDING}\\b|\\bno\\s+(?:ban|restrictions?|rules?\\s+against|prohibition)\\b)`, "iu");

/**
 * True when the answer allows more than the cited text: "anywhere" or "any type" with no such
 * wording in the source, or "not prohibited" read into a document that doesn't say so.
 */
export function widensRule(answer: string, cited: { content: string }[]): boolean {
  const source = cited.map((e) => e.content).join("\n");
  const said = answer.replace(/[’‘]/gu, "'");
  if (NOT_FORBIDDEN.test(said) && !NOT_FORBIDDEN.test(source)) return true;
  if (WIDE.test(source)) return false;
  return said.split(/(?<=[.!؟?،,;؛])\s+|\n/u).some((part) => {
    const wide = WIDE.exec(part);
    if (!wide) return false;
    const before = part.slice(0, wide.index);
    const refusal = [...before.matchAll(REFUSES)].at(-1);
    if (!refusal) return true;
    // "not allowed anywhere" refuses; "if it isn't windy you can camp anywhere" allows.
    const rest = before.slice(refusal.index + refusal[0].length).replace(/^\s+(?:allowed|permitted|مسموح|يسمح|يجوز|تقدر|يمكنك)/iu, "");
    return ALLOWS.test(rest);
  });
}
