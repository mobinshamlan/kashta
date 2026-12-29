import { z } from "zod";
import { FACTORS, CITY_IDS } from "./types";
import { DRIVE_MAX_HOURS } from "./destinations";
import { inSupportedArea, roundOrigin } from "./origin";

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const factorSchema = z.enum(FACTORS as [string, ...string[]]) as z.ZodType<
  "temp" | "wind" | "rain" | "dust" | "clouds" | "moon"
>;

/**
 * The visitor's own starting point, when they chose "Use my location". Rounded to 2 decimals here
 * too, in case a client sent more. A point outside the supported area (or anything malformed) is
 * dropped, and the drive is estimated from `city` instead.
 */
export const originSchema = z
  .object({ lat: z.number(), lon: z.number() })
  .transform(roundOrigin)
  .refine(inSupportedArea)
  .nullish()
  .catch(null);

export const planPrefsSchema = z.object({
  experience: z.enum(["kashta", "stars"]),
  /** Always required: the fallback start, and the nearest listed city when `origin` is used. */
  city: z.enum(CITY_IDS),
  origin: originSchema,
  date: z.union([z.literal("flexible"), dateString]),
  groupSize: z.number().int().min(1).max(40),
  maxDriveHours: z.number().min(0.5).max(DRIVE_MAX_HOURS),
  tempPref: z.enum(["cool", "mild", "warm"]),
  windTolerance: z.enum(["low", "medium", "high"]),
  priorities: z.array(factorSchema).max(3).default([]),
});

export type PlanPrefsInput = z.infer<typeof planPrefsSchema>;

export const interpretRequestSchema = z.object({
  text: z
    .string()
    .trim()
    .min(4, "too_short")
    .max(600, "too_long"),
  locale: z.enum(["ar", "en"]).default("ar"),
  /** The plan on screen, so a question about it can be answered from the app's own data. */
  context: z.object({ slug: z.string().min(1).max(80), date: dateString, prefs: planPrefsSchema }).nullish(),
  /** The last question and its answer, so a follow-up ("why only that?") stays on it. */
  previous: z.object({
    kind: z.enum(["rules", "plan"]).default("rules"),
    question: z.string().trim().min(1).max(600),
    answer: z.string().trim().min(1).max(1500),
    status: z.enum(["answered", "not_covered", "unchecked"]).optional(),
  }).nullish(),
});

const isBlank = (value: unknown) => value === 0 || (typeof value === "string" && value.trim() === "");

function dropBlanks(reply: unknown): unknown {
  if (typeof reply !== "object" || reply === null || Array.isArray(reply)) return reply;
  return Object.fromEntries(Object.entries(reply).filter(([, value]) => !isBlank(value)));
}

/**
 * What Llama must return when it reads a free-text description. Every field is optional:
 * Llama only fills what the user actually said. Unknown keys are dropped. Llama sometimes sends "" or 0
 * for a field nobody mentioned; those count as left out rather than failing the whole reply.
 */
export const interpretedPrefsSchema = z.preprocess(dropBlanks, z.object({
  redirect: z.string().trim().min(1).max(350).nullish(),
  question: z.boolean().nullish(),
  experience: z.enum(["kashta", "stars"]).nullish(),
  city: z.enum(CITY_IDS).nullish(),
  groupSize: z.coerce.number().int().min(1).max(40).nullish(),
  tempPref: z.enum(["cool", "mild", "warm"]).nullish(),
  windTolerance: z.enum(["low", "medium", "high"]).nullish(),
  maxDriveHours: z.coerce.number().min(0.5).max(DRIVE_MAX_HOURS).nullish(),
  date: z.union([z.literal("flexible"), dateString]).nullish(),
  priorities: z.array(factorSchema).max(3).nullish(),
  summary: z.string().max(300).nullish(),
  unclear: z.array(z.string().max(160)).max(5).nullish(),
}));

export type InterpretedPrefs = z.infer<typeof interpretedPrefsSchema>;

export const chatAnswerSchema = z.object({ answer: z.string().trim().min(1).max(700) });

export const explainRequestSchema = z.object({
  slug: z.string().min(1).max(80),
  date: dateString,
  prefs: planPrefsSchema,
  locale: z.enum(["ar", "en"]).default("ar"),
});

export const explanationSchema = z.object({
  summary: z.string().min(1).max(600),
  reasons: z.array(z.string().max(300)).max(5).default([]),
  cautions: z.array(z.string().max(300)).max(5).default([]),
  packing: z.array(z.string().max(160)).max(8).default([]),
  preparations: z.array(z.string().max(300)).max(5).default([]),
  alternative: z
    .object({ slug: z.string(), date: dateString, why: z.string().max(300) })
    .nullish(),
});

export type Explanation = z.infer<typeof explanationSchema>;
