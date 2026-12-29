import spellings from "./rag-spelling.json";

const SPELLINGS = new Map(Object.entries(spellings));

/**
 * "أقدر أشب النار": the documents only say "إشعال النار" and "مسموح", and the search doesn't link the
 * everyday verb to them (its best match scores 0.39, against 0.55 in the documents' words).
 */
const LIGHT_FIRE = /(^|[^ء-ي])((?:[أانتي]قدر|يمديني|يمدينا|ممكن|يصير|عادي)\s+)?[أانتي]?شب\s+(?:ال)?(?:نار|ضو)(?![ء-ي])/gu;

function fixWord(word: string): string {
  const flat = word.replace(/[أإآ]/gu, "ا").replace(/ة/gu, "ه").replace(/ى/gu, "ي");
  const whole = SPELLINGS.get(flat);
  if (whole) return whole;
  // "والشوايه": look up "شوايه" without its attached و/ف/ب/ل/ك and ال.
  const prefix = /^(?:[وف]?(?:[بك]?ال|لل)|[وفبل])(?=.{4,})/u.exec(flat)?.[0];
  const stem = prefix && SPELLINGS.get(flat.slice(prefix.length));
  return stem ? prefix + stem : word;
}

/**
 * The question with Arabic words spelled as the official documents spell them (غرامه → غرامة,
 * اشعال → إشعال). The search is sensitive to it: one letter can push the right excerpt out of the results.
 * Words the documents don't use are left alone. The list comes from rag/spelling.py.
 */
export function matchDocumentSpelling(text: string): string {
  return text.replace(/[ء-ي]{4,}/gu, fixWord).replace(LIGHT_FIRE, (_, before: string, may?: string) => `${before}${may ? "مسموح " : ""}إشعال النار`);
}
