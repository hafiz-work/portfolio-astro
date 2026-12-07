"""Route lines for /pengangkutan-awam: GTFS static shapes (data.gov.my) -> static JSON in public/.

  public/data/pengangkutan-awam/<feed>/<route_id>.json  - [[ [lng, lat], ... ], ...] one line per shape
  public/data/pengangkutan-awam/<feed>/<route_id>.stops.json - [[lng, lat, name, bearing, first,
                                            last, every], ...] the route's stops; bearing = direction
                                            of the route there (degrees from north), so the 3D
                                            shelter faces the road; first/last = "HH:MM" of the
                                            weekday's first and last bus there, every = [low, high]
                                            minutes between buses (10th/90th percentile; null if
                                            one bus)
  public/data/pengangkutan-awam/rel.json                    - Rapid KL rail network: lines (colour, shapes,
                                            scheduled headway) + stations (with first/last train
                                            per direction for each service) + services (weekdays)

Static files (served from the CDN, no Worker) fetched by the /pengangkutan-awam island only when a
route or the rail view is picked. Shapes are simplified (Douglas-Peucker, ~3 m) and
rounded to 5 decimals (~1 m). Re-run with routes.py when operators change routes:

    python3 scripts/pengangkutan-awam/shapes.py          # bus routes + rel.json
    python3 scripts/pengangkutan-awam/shapes.py --bus    # bus routes only (rel.json untouched)
    python3 scripts/pengangkutan-awam/shapes.py --rail   # rel.json only (bus files untouched)
"""

import csv
import io
import json
import pathlib
import math
import re
import shutil
import sys
import urllib.request
import zipfile
from collections import defaultdict

from feeds import FEEDS

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "public/data"
API = "https://api.data.gov.my/gtfs-static/"
TOLERANCE = 0.00003  # degrees, ~3 m


def load(path):
    with urllib.request.urlopen(API + path, timeout=180) as res:
        return zipfile.ZipFile(io.BytesIO(res.read()))


def rows(z, name):
    if name not in z.namelist():
        return []
    return list(csv.DictReader(io.TextIOWrapper(z.open(name), encoding="utf-8-sig")))


def simplify(pts, tol=TOLERANCE):
    """Douglas-Peucker, iterative."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (x1, y1), (x2, y2) = pts[a], pts[b]
        dx, dy = x2 - x1, y2 - y1
        norm = (dx * dx + dy * dy) ** 0.5 or 1e-12
        best, idx = 0.0, -1
        for i in range(a + 1, b):
            x, y = pts[i]
            d = abs(dy * x - dx * y + x2 * y1 - y2 * x1) / norm
            if d > best:
                best, idx = d, i
        if best > tol:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(pts, keep) if k]


def shapes_of(z):
    by = defaultdict(list)
    for r in rows(z, "shapes.txt"):
        by[r["shape_id"]].append((int(r["shape_pt_sequence"]), float(r["shape_pt_lon"]), float(r["shape_pt_lat"])))
    # Sort by the INTEGER sequence. shape_pt_sequence arrives as a string, and a plain sort of the
    # tuples compares it as one: '10' before '9', which scrambles the line into a zig-zag.
    return {
        sid: [[round(x, 5), round(y, 5)] for x, y in simplify([(x, y) for _, x, y in sorted(p, key=lambda t: t[0])])]
        for sid, p in by.items()
    }


def route_shapes(z):
    shapes = shapes_of(z)
    by_route = defaultdict(set)
    for t in rows(z, "trips.txt"):
        if t.get("shape_id") in shapes:
            by_route[t["route_id"]].add(t["shape_id"])
    return {r: [shapes[s] for s in sorted(ids)] for r, ids in by_route.items()}


def mins(t):
    """GTFS "H:MM:SS" (may run past 24:00) -> minutes after midnight; None if blank or malformed."""
    if not re.fullmatch(r"\d{1,2}:\d\d:\d\d", t or ""):
        return None
    h, m, _ = map(int, t.split(":"))
    return h * 60 + m


def route_stops(z, lines):
    """Each route's stops (every trip's, once), with the bearing of the nearest route segment and
    the timetable there: a Monday's service (calendar.txt; else the route's busiest service_id).
    Trips listed in frequencies.txt are templates - run every headway_secs from start_time to
    end_time, each stop at its offset from the trip's first stop."""
    stops = {s["stop_id"]: s for s in rows(z, "stops.txt")}
    trips = rows(z, "trips.txt")
    route_of = {t["trip_id"]: t["route_id"] for t in trips}
    monday = {c["service_id"] for c in rows(z, "calendar.txt") if c.get("monday") == "1"}
    per_service = defaultdict(lambda: defaultdict(int))
    for t in trips:
        per_service[t["route_id"]][t.get("service_id", "")] += 1
    main = {r: next((sv for sv in c if sv in monday), max(c, key=c.get)) for r, c in per_service.items()}
    main_trip = {t["trip_id"] for t in trips if main.get(t["route_id"]) == t.get("service_id", "")}
    freq = defaultdict(list)
    for f in rows(z, "frequencies.txt"):
        freq[f["trip_id"]].append((mins(f["start_time"]), mins(f["end_time"]), max(1, int(f["headway_secs"]) // 60)))
    by_route = defaultdict(dict)
    times = defaultdict(list)
    trip_stops = defaultdict(list)
    for st in rows(z, "stop_times.txt"):
        r = route_of.get(st["trip_id"])
        s = stops.get(st["stop_id"])
        if r and s:
            by_route[r][st["stop_id"]] = s
            t = mins(st.get("departure_time") or st.get("arrival_time") or "")
            if st["trip_id"] in main_trip and t is not None:
                trip_stops[st["trip_id"]].append((int(st["stop_sequence"]), st["stop_id"], t))
    for trip, ss in trip_stops.items():
        ss.sort()
        r = route_of[trip]
        t0 = ss[0][2]
        for _, stop_id, t in ss:
            if trip in freq:
                for start, end, every in freq[trip]:
                    times[(r, stop_id)].extend(range(start + t - t0, end + t - t0 + 1, every))
            else:
                times[(r, stop_id)].append(t)
    out = {}
    for r, ss in by_route.items():
        segs = [(a, b) for line in lines.get(r, []) for a, b in zip(line, line[1:])]
        res = []
        for s in ss.values():
            x, y = float(s["stop_lon"]), float(s["stop_lat"])
            bearing = 0
            if segs:
                a, b = min(segs, key=lambda ab: (ab[0][0] + ab[1][0] - 2 * x) ** 2 + (ab[0][1] + ab[1][1] - 2 * y) ** 2)
                bearing = round(math.degrees(math.atan2((b[0] - a[0]) * math.cos(math.radians(y)), b[1] - a[1])) % 360)
            ts = sorted(set(times.get((r, s["stop_id"]), [])))
            gaps = sorted(b - a for a, b in zip(ts, ts[1:]))
            hm = lambda m: f"{m // 60 % 24:02d}:{m % 60:02d}"  # noqa: E731 - GTFS times run past 24:00
            res.append([round(x, 5), round(y, 5), s.get("stop_name", "").strip(), bearing,
                        hm(ts[0]) if ts else None, hm(ts[-1]) if ts else None, [gaps[len(gaps) // 10], gaps[len(gaps) * 9 // 10]] if gaps else None])
        out[r] = res
    return out


def rail_times(z):
    """Rail: first and last departure at each stop, per direction (the trip's last stop_id - an id,
    not the headsign: "to Putrajaya" ends at "Putrajaya Sentral") and service.
    frequencies.txt trips are templates leaving the first stop every headway_secs from start_time
    up to (not at) end_time - the earlier reading, so a last train is never shown later than the
    template allows. A trip's own last stop is skipped: nothing leaves a terminus towards itself.
    Returns ({(stop_id, end_stop_id): {service_id: [first, last]}}, [service_id, ...] in first-seen order)."""
    trips = {t["trip_id"]: t for t in rows(z, "trips.txt")}
    freq = defaultdict(list)
    for f in rows(z, "frequencies.txt"):
        s, e = mins(f["start_time"]), mins(f["end_time"])
        if f["trip_id"] in trips and s is not None and e is not None:
            freq[f["trip_id"]].extend(range(s, e, max(1, int(f["headway_secs"]) // 60)))
    by_trip = defaultdict(list)
    for st in rows(z, "stop_times.txt"):
        t = mins(st.get("departure_time") or st.get("arrival_time") or "")
        if st["trip_id"] in trips and t is not None:
            by_trip[st["trip_id"]].append((int(st["stop_sequence"]), st["stop_id"], t))
    out = defaultdict(dict)
    services = []
    for trip, ss in by_trip.items():
        ss.sort()
        info = trips[trip]
        dest = ss[-1][1]
        sv = info.get("service_id", "")
        if sv not in services:
            services.append(sv)
        starts = freq.get(trip) or [ss[0][2]]
        for _, stop_id, t in ss[:-1]:
            off = t - ss[0][2]
            lo, hi = min(starts) + off, max(starts) + off
            cur = out[(stop_id, dest)].get(sv)
            out[(stop_id, dest)][sv] = [min(lo, cur[0]), max(hi, cur[1])] if cur else [lo, hi]
    return out, services


# Bus (and any feed with shapes): one file per route. Only each feed's own folder is cleared - the
# rail files beside them (rel.json, rel3d.json from shapes3d.py) stay. --rail skips them.
for feed in [] if "--rail" in sys.argv else FEEDS:
    try:
        z = load(feed["static"])
    except (zipfile.BadZipFile, OSError) as e:
        print(f"{feed['id']}: skipped ({e})")
        continue
    lines = route_shapes(z)
    stops = route_stops(z, lines)
    d = OUT / "pengangkutan-awam" / feed["id"]
    shutil.rmtree(d, ignore_errors=True)
    d.mkdir(parents=True, exist_ok=True)
    for route_id, shapes in lines.items():
        (d / f"{route_id}.json").write_text(json.dumps(shapes, separators=(",", ":")))
    for route_id, ss in stops.items():
        (d / f"{route_id}.stops.json").write_text(json.dumps(ss, separators=(",", ":"), ensure_ascii=False))
    print(f"{feed['id']}: {len(lines)} routes with shapes, {len(stops)} with stops")

if "--bus" in sys.argv:
    sys.exit(0)

# Prasarana's stops.txt quirks: Kajang Line stops say route "MRT" (routes.txt: "KGL"),
# sponsor names ride along on some stations and one interchange is spelt two ways -
# so interchanges match by name, names are cleaned in station_names.py (shared with shapes3d.py).
from station_names import STOP_ROUTE, line_color, line_name, station_name  # noqa: E402


# Rapid KL rail: no live positions on data.gov.my, so the network itself.
z = load("prasarana?category=rapid-rail-kl")
lines = route_shapes(z)
headway = defaultdict(list)
trip_route = {t["trip_id"]: t["route_id"] for t in rows(z, "trips.txt")}
for f in rows(z, "frequencies.txt"):
    if f["trip_id"] in trip_route:
        headway[trip_route[f["trip_id"]]].append(int(f["headway_secs"]) // 60)
times, services = rail_times(z)


def rail_runs(z, services):
    """Per route: `run` = per direction, [[stop_id, minutes from the trip's first stop], ...] in
    order (running times are the same every day, so the first trip seen of each direction);
    `every` = per service (in `services` order), [[start, end, minutes between trains], ...] for
    the journey planner's wait at a change."""
    trips = {t["trip_id"]: t for t in rows(z, "trips.txt")}
    seqs = defaultdict(list)
    for st in rows(z, "stop_times.txt"):
        t = mins(st.get("departure_time") or st.get("arrival_time") or "")
        if st["trip_id"] in trips and t is not None:
            seqs[st["trip_id"]].append((int(st["stop_sequence"]), st["stop_id"], t))
    run = defaultdict(dict)
    for trip, ss in seqs.items():
        info = trips[trip]
        run[info["route_id"]].setdefault(info.get("direction_id", ""), [[s, t - sorted(ss)[0][2]] for _, s, t in sorted(ss)])
    every = defaultdict(lambda: [[] for _ in services])
    for f in rows(z, "frequencies.txt"):
        info = trips.get(f["trip_id"])
        # Direction 0 only: both directions run to the same pattern, and every route has a 0.
        if not info or info.get("service_id") not in services or info.get("direction_id") != "0":
            continue
        s, e = mins(f["start_time"]), mins(f["end_time"])
        if s is not None and e is not None:
            every[info["route_id"]][services.index(info["service_id"])].append([s, e, max(1, int(f["headway_secs"]) // 60)])
    return {r: {"run": [run[r][d] for d in sorted(run[r])], "every": every[r]} for r in run}


runs = rail_runs(z, services)
DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]  # JS getDay order
calendar = {c["service_id"]: c for c in rows(z, "calendar.txt")}
hm = lambda m: f"{m // 60 % 24:02d}:{m % 60:02d}"  # noqa: E731 - GTFS times run past 24:00
# Which service runs on which weekday (0 = Sunday), and until when the feed says it is valid.
rel_services = [
    {"id": sv, "days": [i for i, d in enumerate(DAYS) if calendar.get(sv, {}).get(d) == "1"], "until": calendar.get(sv, {}).get("end_date")}
    for sv in services
]
rel = {
    "services": rel_services,
    "lines": [
        {
            "id": r["route_id"],
            "short": r["route_short_name"],
            "name": line_name(r),
            "ends": r.get("route_desc", ""),
            "color": line_color(r),
            "headway": [min(headway[r["route_id"]]), max(headway[r["route_id"]])] if headway[r["route_id"]] else None,
            "shapes": lines.get(r["route_id"], []),
            **runs.get(r["route_id"], {}),
        }
        for r in rows(z, "routes.txt")
        if r.get("status", "valid") == "valid"
    ],
    "stations": [
        {
            "id": s["stop_id"],
            "name": station_name(s["stop_name"]),
            "lat": round(float(s["stop_lat"]), 6),
            "lng": round(float(s["stop_lon"]), 6),
            "line": STOP_ROUTE.get(s["route_id"], s["route_id"]),
            "oku": s.get("isOKU", "").lower() == "true",
            # [end station id, [first, last] or null per entry of "services"], one per direction.
            "times": [
                [dest, [[hm(fl[0]), hm(fl[1])] if (fl := by_sv.get(sv["id"])) else None for sv in rel_services]]
                for (stop_id, dest), by_sv in sorted(times.items())
                if stop_id == s["stop_id"]
            ],
        }
        for s in rows(z, "stops.txt")
        if s.get("status", "valid") == "valid"
    ],
}
(OUT / "pengangkutan-awam" / "rel.json").write_text(json.dumps(rel, separators=(",", ":"), ensure_ascii=False))
print(f"rel: {len(rel['lines'])} lines, {len(rel['stations'])} stations, {sum(len(l['shapes']) for l in rel['lines'])} shapes")
