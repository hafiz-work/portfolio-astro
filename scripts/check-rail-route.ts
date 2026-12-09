// bun scripts/check-rail-route.ts - rail journey planner (src/components/pengangkutan-awam/rail-route.ts)
// against the real network file public/data/pengangkutan-awam/rel.json.
import { expect } from "bun:test";
import { CHANGE_WALK_MIN, journeyMinutes, lastDeparture, legMinutes, timetableMin, nearestStations, planRoute, serviceOn, sliceShape, stationNames, trainTimesOn, type LineTimes, type RailService, type RailStation } from "../src/components/pengangkutan-awam/rail-route";
import { distanceKm } from "../src/lib/geo";

const rel = (await Bun.file(new URL("../public/data/pengangkutan-awam/rel.json", import.meta.url)).json()) as { stations: RailStation[]; services: RailService[]; lines: LineTimes[] };
const st = rel.stations;

// Same line: Kelana Jaya -> KLCC, no change, towards Gombak (KJ ids count down that way).
const kj = planRoute(st, "Kelana Jaya", "KLCC")!;
expect(kj.transfers, "KJ transfers").toBe(0);
expect(kj.legs.length, "KJ legs").toBe(1);
expect(kj.legs[0].line, "KJ line").toBe("KJ");
expect(kj.legs[0].towards.name, "KJ towards").toBe("Gombak");
expect(kj.stops, "KJ total stops").toBe(kj.legs[0].stops);
expect(kj.legs[0].path[0].name, "KJ path start").toBe("Kelana Jaya");
expect(kj.legs[0].path.at(-1)!.name, "KJ path end").toBe("KLCC");
expect(kj.legs[0].stops, "KJ stops = path - 1").toBe(kj.legs[0].path.length - 1);

// One transfer: Kelana Jaya line -> Ampang line, change at Masjid Jamek.
const ag = planRoute(st, "Kelana Jaya", "Ampang")!;
expect(ag.transfers, "KJ->AG transfers").toBe(1);
expect(ag.legs.map((l) => l.line), "KJ->AG lines").toEqual(["KJ", "AG"]);
expect(ag.legs[0].to.name, "KJ->AG change station").toBe("Masjid Jamek");
expect(ag.legs[1].towards.name, "AG towards").toBe("Ampang");
expect(ag.stops, "KJ->AG total stops").toBe(ag.legs[0].stops + ag.legs[1].stops);

// Shared AG/SP trunk: Sentul Timur -> Bukit Jalil stays on the Sri Petaling line (no needless change).
expect(planRoute(st, "Sentul Timur", "Bukit Jalil")!.transfers, "SP direct").toBe(0);

// Start at an interchange: no transfer counted for picking the right platform.
expect(planRoute(st, "Masjid Jamek", "Ampang")!.transfers, "start at interchange").toBe(0);

// Unknown / same station.
expect(planRoute(st, "Tiada Stesen", "KLCC"), "unknown from").toBeNull();
expect(planRoute(st, "KLCC", "Tiada Stesen"), "unknown to").toBeNull();
expect(planRoute(st, "KLCC", "KLCC"), "same station").toBeNull();

// Names deduped (interchanges once), sorted.
const names = stationNames(st);
expect(names.filter((n) => n === "Masjid Jamek").length, "dedupe Masjid Jamek").toBe(1);
expect(names.length, "names count").toBe(new Set(st.map((s) => s.name)).size);

// Shape slice: nearest vertices, either direction.
const shape: [number, number][] = [[0, 0], [1, 0], [2, 0], [3, 0]];
expect(sliceShape(shape, { lng: 0.9, lat: 0 }, { lng: 2.1, lat: 0 }), "slice forward").toEqual([[1, 0], [2, 0]]);
expect(sliceShape(shape, { lng: 3, lat: 0 }, { lng: 1, lat: 0 }), "slice backward").toEqual([[3, 0], [2, 0], [1, 0]]);

// Haversine: KLCC -> Masjid Jamek is about 1.9 km.
const d = distanceKm(3.1588, 101.7134, 3.1497, 101.6964);
expect(d, "distanceKm").toBeGreaterThanOrEqual(1.7);
expect(d, "distanceKm").toBeLessThanOrEqual(2.2);

// Interchanges joined by the cleaned names (shapes.py): KL Sentral (KJ <-> Monorail), USJ 7 (KJ <-> BRT).
const mono = planRoute(st, "Kelana Jaya", "Tun Sambanthan")!;
expect(mono.legs.some((l) => l.to.name === "KL Sentral" || l.from.name === "KL Sentral"), "KL Sentral transfer").toBe(true);
expect(planRoute(st, "Kelana Jaya", "Sunway Lagoon"), "USJ 7 links the BRT").not.toBeNull();
// First/last train (shapes.py rail_times): every station has times; a terminus only one direction;
// Monday picks the Isnin-Jumaat timetable, first before last (last may run past midnight).
expect(st.every((s) => s.times?.length), "every station has times").toBe(true);
const kl = trainTimesOn(st.find((s) => s.id === "KJ15")!.times, rel.services, 1)!;
expect(kl.label, "weekday label").toBe("Isnin-Jumaat");
const nameOf = (id: string) => st.find((s) => s.id === id)?.name;
expect(kl.rows.map((r) => nameOf(r.to)).sort(), "KL Sentral both ways").toEqual(["Gombak", "Putra Heights"]);
expect(trainTimesOn(st.find((s) => s.id === "KJ1")!.times, rel.services, 1)!.rows.map((r) => nameOf(r.to)), "Gombak terminus").toEqual(["Putra Heights"]);
expect(st.every((s) => s.times!.every(([to]) => nameOf(to))), "every direction ends at a known station").toBe(true);
expect(trainTimesOn(st.find((s) => s.id === "KJ15")!.times, rel.services, 0)!.label, "Sunday label").toBe("Ahad");
for (const s of st) for (const [, per] of s.times!) for (const fl of per) if (fl) expect(fl[0] < fl[1] || fl[1] < "03:00", `${s.id} first before last`).toBe(true);
expect(trainTimesOn(undefined, rel.services, 1), "no times").toBeNull();
// Nearest stations: standing at KL Sentral's KJ platform, KL Sentral comes first and only once
// (KJ + Monorail share the name), sorted by distance, all within the limit; far away -> none.
const ks = st.find((s) => s.id === "KJ15")!;
const near = nearestStations(st, ks.lat, ks.lng);
expect(near[0].station.name, "nearest = where you stand").toBe("KL Sentral");
expect(near[0].walkMin, "1 minute minimum").toBe(1);
expect(new Set(near.map((x) => x.station.name)).size, "one row per place").toBe(near.length);
expect(near.every((x, i) => i === 0 || x.km >= near[i - 1].km), "sorted by distance").toBe(true);
expect(near.length, "three by default").toBe(3);
expect(nearestStations(st, 5.4, 100.3).length, "Penang: no Rapid KL station within 3 km").toBe(0);
expect(near[1].walkMin, "walk at 80 m/min").toBe(Math.max(1, Math.ceil((near[1].km * 1000) / 80)));
// Journey time (shapes.py rail_runs). Kelana Jaya -> KLCC: 6:38 -> 7:15 in Prasarana's
// stop_times.txt (KJL_MonFri_0) = 37 minutes, either way round.
const kjLine = rel.lines.find((l) => l.id === "KJ");
expect(legMinutes(kjLine, "KJ24", "KJ10"), "Kelana Jaya -> KLCC").toBe(37);
expect(legMinutes(kjLine, "KJ10", "KJ24"), "KLCC -> Kelana Jaya").toBeGreaterThan(0);
expect(legMinutes(kjLine, "KJ24", "KJ24"), "same stop").toBeNull();
const mon = serviceOn(rel.services, 1);
const direct = journeyMinutes(kj, rel.lines, mon, 10 * 60)!;
expect(direct.total, "no change = the ride").toBe(legMinutes(kjLine, kj.legs[0].from.id, kj.legs[0].to.id)!);
// One change at 10:00 on a Monday: ride + ride + walk + half the Ampang line's gap then.
const change = journeyMinutes(ag, rel.lines, mon, 10 * 60)!;
const agGap = rel.lines.find((l) => l.id === "AG")!.every![mon].find(([s0, e]) => 600 + change.legs[0].ride >= s0 && 600 + change.legs[0].ride < e)![2];
expect(change.legs[1].wait, "change wait").toBe(CHANGE_WALK_MIN + Math.ceil(agGap / 2));
expect(change.total, "total adds up").toBe(change.legs[0].ride + change.legs[1].wait + change.legs[1].ride);
expect(change.outside, "10:00 is in service").toBe(false);
expect(journeyMinutes(ag, rel.lines, mon, 3 * 60)!.outside, "3 am: no trains at the change").toBe(true);
// Last departure. Direct: the last train from the first station in that direction.
expect(timetableMin("00:13"), "after midnight counts as 24:13").toBe(24 * 60 + 13);
const kjFrom = kj.legs[0].from;
const kjEnd = rel.lines.find((l) => l.id === "KJ")!.run!.find((r) => r.findIndex(([id]) => id === kjFrom.id) < r.findIndex(([id]) => id === kj.legs[0].to.id))!.at(-1)![0];
expect(lastDeparture(kj, rel.lines, mon), "direct = that train").toBe(timetableMin(kjFrom.times!.find(([e]) => e === kjEnd)![1][mon]![1]));
// One change: no later than the first leg's own last train, and leaving then (ride + walk) is no
// later than the second leg's last train from the change station.
const agLast = lastDeparture(ag, rel.lines, mon)!;
const [l0, l1] = ag.legs;
const agEnd = rel.lines.find((l) => l.id === "AG")!.run!.find((r) => r.findIndex(([id]) => id === l1.from.id) >= 0 && r.findIndex(([id]) => id === l1.from.id) < r.findIndex(([id]) => id === l1.to.id))!.at(-1)![0];
const secondLast = timetableMin(l1.from.times!.find(([e]) => e === agEnd)![1][mon]![1]);
expect(agLast + change.legs[0].ride + CHANGE_WALK_MIN <= secondLast, "makes the connection").toBe(true);
expect(agLast).toBeGreaterThan(20 * 60); // an evening time, not a lost day
// The feed's calendar ends on a fixed date (Prasarana extends it in place). Fail 14 days ahead so
// rel.json is regenerated (python3 scripts/pengangkutan-awam/shapes.py --rail) before the cards say "tamat tempoh".
const soon = Number(new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10).replaceAll("-", ""));
for (const sv of rel.services) expect(Number(sv.until ?? 99999999), `service ${sv.id} ends ${sv.until} - re-fetch the GTFS and run shapes.py --rail`).toBeGreaterThan(soon);
console.log("check-rail-route: ok", `KJ->AG ${ag.stops} stops via ${ag.legs[0].to.name}`);
