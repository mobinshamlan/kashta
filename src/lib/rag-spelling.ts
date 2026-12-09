import spellings from "./rag-spelling.json";

const SPELLINGS = new Map(Object.entries(spellings));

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
  return text.replace(/[ء-ي]{4,}/gu, fixWord);
}
