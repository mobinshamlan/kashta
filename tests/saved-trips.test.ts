import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTrips, withTrip, type SavedTrip } from "../src/lib/saved-trips";
import { tripCalendar } from "../src/lib/trip-calendar";

const trip = (night: string, slug = "saad-national-park"): SavedTrip => ({ slug, night, mode: "kashta", query: `mode=kashta&place=${slug}&night=${night}`, items: ["permit"] });

test("saved trips: past nights and broken entries go, the soonest comes first", () => {
  const raw = JSON.stringify([trip("2026-12-31"), trip("2026-12-30"), trip("2026-12-28"), { slug: "nowhere", night: "2026-12-30" }, null]);
  assert.deepEqual(parseTrips(raw, "2026-12-29").map((t) => t.night), ["2026-12-30", "2026-12-31"]);
  for (const bad of [null, "", "{}", "not json"]) assert.deepEqual(parseTrips(bad, "2026-12-29"), []);
});

test("a date that doesn't exist, or a link that opens another plan, is dropped", () => {
  const good = trip("2026-12-30");
  const bad = [trip("2026-99-99"), trip("2027-02-30"), { ...good, mode: "stars" }, { ...good, query: "mode=kashta&place=saad-national-park&night=2026-12-31" }, { ...good, query: "" }];
  assert.deepEqual(parseTrips(JSON.stringify([...bad, good]), "2026-12-29"), [good]);
});

test("saving the same place and night again updates it instead of adding a second", () => {
  const list = withTrip(withTrip([], trip("2026-12-30")), { ...trip("2026-12-30"), query: "new" });
  assert.equal(list.length, 1);
  assert.equal(list[0].query, "new");
});

const plan = "mode=kashta&night=2026-12-30&place=saad-national-park&step=4&city=riyadh&group=5&leave=15:45&lang=ar";

test("the calendar entry starts at the leave-by time in Saudi time and links back to the plan", () => {
  const ics = tripCalendar(new URLSearchParams(plan), "https://kashta.example")!;
  assert.match(ics, /DTSTART:20261230T124500Z\r\n/);
  assert.match(ics, /DTEND:20261230T210000Z\r\n/);
  const whole = ics.replace(/\r\n /g, "");
  assert.match(whole, /URL:https:\/\/kashta\.example\/\?mode=kashta&night=2026-12-30&place=saad-national-park&city=riyadh&group=5&step=4\r\n/);
  for (const line of ics.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75);
});

test("the calendar refuses anything that isn't a real plan and drops unknown settings", () => {
  for (const bad of ["", plan.replace("saad-national-park", "nowhere"), plan.replace("2026-12-30", "2026-02-30"), plan.replace("15:45", "99:99"), plan.replace("kashta", "surf")])
    assert.equal(tripCalendar(new URLSearchParams(bad), "https://kashta.example"), null);
  const ics = tripCalendar(new URLSearchParams(`${plan}&evil=1&pri=%0D%0AX:1`), "https://kashta.example")!;
  assert.ok(!ics.includes("evil") && !ics.includes("X:1"));
});
