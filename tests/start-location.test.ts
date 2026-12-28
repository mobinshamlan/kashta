import assert from "node:assert/strict";
import { test } from "node:test";
import { ORIGINS, distanceKm, estimateDrive, getDestination } from "../src/lib/destinations";
import { DICTS } from "../src/lib/i18n";
import { extractCity } from "../src/lib/interpretation";
import { cleanOrigin, inSupportedArea, nearestCity, roundOrigin, startOf } from "../src/lib/origin";
import { DEFAULT_PREFS } from "../src/lib/prefs-storage";
import { planPrefsSchema } from "../src/lib/schemas";
import { buildPlanShareUrl, parsePlanShareParams } from "../src/lib/share-link";
import { DEFAULT_TUNE, tuneFromParams, tuneKey } from "../src/lib/tune";
import { CITY_IDS, type PlanPrefs } from "../src/lib/types";

// Saudi Arabia's mainland lies within about 16–33° N and 34.5–56° E.
const SA = { minLat: 16, maxLat: 32.5, minLon: 34.5, maxLon: 56 };

test("every region has a starting city, each with a name in both languages and coordinates inside Saudi Arabia", () => {
  assert.equal(CITY_IDS.length, 16);
  for (const c of CITY_IDS) {
    const p = ORIGINS[c];
    assert.ok(p.lat > SA.minLat && p.lat < SA.maxLat && p.lon > SA.minLon && p.lon < SA.maxLon, `${c} is outside the kingdom`);
    assert.ok(DICTS.ar.common.cities[c] && /[؀-ۿ]/u.test(DICTS.ar.common.cities[c]), `${c} has no Arabic name`);
    assert.ok(DICTS.en.common.cities[c] && /^[A-Za-z' -]+$/u.test(DICTS.en.common.cities[c]), `${c} has no English name`);
  }
});

test("city coordinates match known straight-line distances within 10%", () => {
  const near = (a: keyof typeof ORIGINS, b: keyof typeof ORIGINS, km: number) => {
    const d = distanceKm(ORIGINS[a], ORIGINS[b]);
    assert.ok(Math.abs(d - km) / km <= 0.1, `${a}–${b}: ${Math.round(d)} km, expected about ${km}`);
  };
  near("riyadh", "jeddah", 850);
  near("riyadh", "dammam", 385);
  near("jeddah", "taif", 125);
  near("riyadh", "hail", 545);
  near("tabuk", "madinah", 525);
  near("abha", "jazan", 150);
  near("dammam", "ahsa", 125);
  near("sakaka", "arar", 140);
});

test("the nearest listed city is found for a point", () => {
  assert.equal(nearestCity({ lat: 21.27, lon: 40.42 }), "taif");
  assert.equal(nearestCity({ lat: 24.8, lon: 46.7 }), "riyadh");
  assert.equal(nearestCity({ lat: 25.4, lon: 49.6 }), "ahsa");
  assert.equal(nearestCity({ lat: 30.9, lon: 41.1 }), "arar");
});

test("a location is rounded to 2 decimals and must lie in the supported area", () => {
  assert.deepEqual(roundOrigin({ lat: 21.273456, lon: 40.415789 }), { lat: 21.27, lon: 40.42 });
  assert.ok(inSupportedArea({ lat: 21.27, lon: 40.42 }));
  assert.ok(inSupportedArea({ lat: 25.2, lon: 55.27 }), "the Gulf is inside the generous box");
  assert.ok(!inSupportedArea({ lat: 51.5, lon: -0.12 }));
  assert.ok(!inSupportedArea({ lat: Number.NaN, lon: 40 }));
  assert.equal(cleanOrigin({ lat: 51.5, lon: -0.12 }), null);
  assert.equal(cleanOrigin("21,40"), null);
  assert.deepEqual(cleanOrigin({ lat: 21.27345, lon: 40.4161 }), { lat: 21.27, lon: 40.42 });
});

test("the plan request takes an optional origin, rounds it, and drops one outside the area", () => {
  const body = { ...DEFAULT_PREFS, city: "taif" };
  const withOrigin = planPrefsSchema.parse({ ...body, origin: { lat: 21.27345, lon: 40.41612 } });
  assert.deepEqual(withOrigin.origin, { lat: 21.27, lon: 40.42 });
  assert.equal(withOrigin.city, "taif");

  const without = planPrefsSchema.parse(body);
  assert.equal(without.origin ?? null, null);

  // Outside the box or malformed: the origin is rejected and the plan falls back to the city.
  for (const origin of [{ lat: 51.5, lon: -0.12 }, { lat: "21", lon: 40 }, { lat: 21 }, "here"]) {
    const parsed = planPrefsSchema.safeParse({ ...body, origin });
    assert.ok(parsed.success);
    assert.equal(parsed.data.origin, null);
    assert.equal(parsed.data.city, "taif");
  }

  // The city stays required: it is the fallback.
  assert.ok(!planPrefsSchema.safeParse({ ...body, city: undefined, origin: { lat: 21.27, lon: 40.42 } }).success);
});

test("drive times are measured from the location when it is used, else from the city", () => {
  const place = getDestination("saad-national-park")!;
  const here = { lat: 24.1, lon: 46.4 };
  assert.deepEqual(startOf({ city: "riyadh", origin: here }), here);
  assert.equal(startOf({ city: "riyadh", origin: null }), "riyadh");
  assert.notEqual(estimateDrive(place, here).hours, estimateDrive(place, "riyadh").hours);
  // A different location is a different scored data set.
  assert.notEqual(tuneKey("kashta", { ...DEFAULT_TUNE, origin: here }), tuneKey("kashta", DEFAULT_TUNE));
});

test("links never carry coordinates: a shared plan carries the nearest city instead", () => {
  const prefs: PlanPrefs = { ...DEFAULT_PREFS, city: "taif", origin: { lat: 21.27, lon: 40.42 } };
  const link = buildPlanShareUrl("https://kashta.example", "saad-national-park", "2020-01-02", prefs)!;
  assert.ok(link);
  const url = new URL(link);
  assert.equal(url.searchParams.get("city"), "taif");
  assert.ok(!/21\.27|40\.42|lat|lon|origin/u.test(link), link);
  const parsed = parsePlanShareParams(Object.fromEntries(url.searchParams));
  assert.equal(parsed.kind, "valid");
  if (parsed.kind === "valid") assert.equal(parsed.value.prefs.origin ?? null, null);
  // An address never sets a location either.
  assert.equal(tuneFromParams(new URLSearchParams("city=taif&origin=21.27,40.42&lat=21.27&lon=40.42")).origin, null);
});

test("the chat understands the new starting cities, in Arabic and English spellings", () => {
  assert.equal(extractCity("طالعين من الطائف يوم الخميس"), "taif");
  assert.equal(extractCity("احنا من حايل ونبي كشتة"), "hail");
  assert.equal(extractCity("نطلع من الاحساء"), "ahsa");
  assert.equal(extractCity("we're leaving from Hofuf"), "ahsa");
  assert.equal(extractCity("from Tabuk on Friday"), "tabuk");
  assert.equal(extractCity("ساكنين في جيزان"), "jazan");
  assert.equal(extractCity("من الجوف"), "sakaka");
  assert.equal(extractCity("based in Arar"), "arar");
  assert.equal(extractCity("من الباحة"), "baha");
  assert.equal(extractCity("from Najran"), "najran");
  // A passing mention is still not a start.
  assert.equal(extractCity("نبي مكان مثل الطائف"), null);
});
