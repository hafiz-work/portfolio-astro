"""3D network for /pengangkutan-awam: GTFS + OSM -> public/data/pengangkutan-awam/rel3d.json

`shapes.py` produces `rel.json` for the 2D map and the planner. This adds what 3D needs and nothing
it does not: a metric plane, a drawn height per path point, distances along each shape, where each
stop sits on it, tunnel ranges, and a full timetable per direction.

What 3D needs that rel.json cannot give it:

  height per point   rel.json has [lng, lat] only. Without a y there is no viaduct, no tunnel and
                     no underground station. Height comes from OSM: a way tagged tunnel=* is drawn
                     below ground, layer>0 or bridge=* above it, everything else at grade.
  metres not degrees shaders and distance maths want a metric plane, so everything is projected
                     once here rather than per frame in the browser.
  distance arrays    trains are placed by "metres along", and that needs a cumulative distance per
                     shape plus the distance of every stop along it.
  dwell times        GTFS stop_times carries arrival and departure separately; a train must sit at a
                     platform, not glide through it.
  timetable windows  frequencies.txt gives the real headway windows per service. rel.json's single
                     [peak, offpeak] pair cannot animate a day.

Heights and tunnels come from OSM. Overpass is tried first because it is small and current; when it
is unreachable (it is, often) the Geofabrik extract is used instead. When neither is available the
script still runs and marks every height as estimated - a build must never fail because a third
party is down.

    python3 scripts/pengangkutan-awam/shapes3d.py             # Overpass, then PBF fallback
    python3 scripts/pengangkutan-awam/shapes3d.py --pbf PATH  # a local extract, no network
    python3 scripts/pengangkutan-awam/shapes3d.py --no-osm    # GTFS only, heights estimated

Attribution: timetable from data.gov.my (CC BY 4.0); geometries and heights from OpenStreetMap
(ODbL). Both are shown on the page.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import math
import pathlib
import time
import sys
import urllib.parse
import urllib.request
import zipfile
from collections import defaultdict

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "public/data/pengangkutan-awam" / "rel3d.json"
# The raw OSM ways, cached on disk. Overpass is at capacity often enough that a build which depends
# on it being up is a build that fails at random; the cache makes a run reproducible after the first
# success. It is ~5 MB and holds OSM data, so it carries the ODbL attribution in its own file.
OSM_CACHE = ROOT / ".cache" / "kl-rail-osm.json"

API = "https://api.data.gov.my/gtfs-static/"
RAIL = "prasarana?category=rapid-rail-kl"

# The plane every coordinate is projected onto. Chosen once, never changed: a different origin
# would move every baked coordinate in the app.
ORIGIN_LAT = 3.1478
ORIGIN_LON = 101.6953
M_PER_DEG_LAT = 110574.0
M_PER_DEG_LON = 111152.0

# Drawn heights, metres. These are drawing values, not survey values: a viaduct is about 8 m above
# the street in reality and is drawn at 8 so a train reads correctly against a 20 m building.
H_AT_GRADE = 1.5
H_VIADUCT = 8.0
H_TUNNEL_DEEP = -12.0   # default tunnel depth where OSM gives no better answer
DWELL_MIN = 15          # seconds, used when stop_times has no separate arrival
HEADWAY_SPLIT = 120     # a headway below this is a single trip, not a frequency

# OSM → which line. GTFS stop order is the authority for the path; OSM only supplies height and
# tunnel ranges, matched by proximity. Names differ between the two, so this is by route, not name.
OVERPASS_MIRRORS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
OVERPASS_TIMEOUT = 120
OSM_BBOX = (2.90, 101.30, 3.50, 102.00)   # south, west, north, east


# --------------------------------------------------------------------------- GTFS

def fetch_gtfs(path: str) -> zipfile.ZipFile:
    req = urllib.request.Request(API + path, headers={"User-Agent": "portfolio-shapes3d/1.0"})
    with urllib.request.urlopen(req, timeout=240) as res:
        # data.gov.my answers 302 to S3; urlopen follows it, unlike a bare curl.
        return zipfile.ZipFile(io.BytesIO(res.read()))


def rows(z: zipfile.ZipFile, name: str) -> list[dict[str, str]]:
    if name not in z.namelist():
        return []
    return list(csv.DictReader(io.TextIOWrapper(z.open(name), encoding="utf-8-sig")))


def hms(value: str) -> int | None:
    """GTFS time → seconds since midnight. GTFS may exceed 24:00 for a trip that started yesterday."""
    if not value:
        return None
    parts = value.split(":")
    if len(parts) != 3:
        return None
    try:
        return int(parts[0]) * 3600 + int(parts[1]) * 60 + int(parts[2])
    except ValueError:
        return None


SERVICES = {
    # calendar.txt service_id → our key
    "MonFri": "weekday",
    "Sat": "saturday",
    "Sun": "sunday",
}


# --------------------------------------------------------------------------- projection

def project(lat: float, lon: float) -> tuple[float, float]:
    """Metres east and south of the origin. Two scale factors: a degree of longitude is shorter."""
    return ((lon - ORIGIN_LON) * M_PER_DEG_LON, -(lat - ORIGIN_LAT) * M_PER_DEG_LAT)


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371008.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


# --------------------------------------------------------------------------- OSM

def osm_from_cache() -> list[dict] | None:
    """The OSM ways from a previous successful run, or None.

    A cached copy is preferred over no heights but never over fresh ones: the caller tries Overpass
    first. OSM rail geometry changes on the order of months, so a cache a few weeks old is reliable.
    """
    if not OSM_CACHE.exists():
        return None
    try:
        payload = json.loads(OSM_CACHE.read_text())
    except (OSError, ValueError):
        return None
    ways = payload.get("ways") or []
    if not ways:
        return None
    age_days = (time.time() - payload.get("fetched", 0)) / 86400
    print(f"  osm: {len(ways)} ways from cache ({age_days:.0f} days old)")
    return ways


def osm_to_cache(ways: list[dict]) -> None:
    """Store the raw ways so the next run does not depend on Overpass being up."""
    try:
        OSM_CACHE.parent.mkdir(parents=True, exist_ok=True)
        OSM_CACHE.write_text(
            json.dumps(
                {"fetched": time.time(), "attribution": "© OpenStreetMap contributors (ODbL)", "ways": ways},
                separators=(",", ":"),
            )
        )
    except OSError as exc:
        print(f"  osm: could not write the cache ({exc})")


def osm_via_overpass() -> list[dict] | None:
    """Rail ways with a height hint, or None when every mirror is unreachable.

    Overpass is preferred: it answers in seconds and its data is current. It is also frequently at
    capacity, which is why this returns None rather than raising.
    """
    south, west, north, east = OSM_BBOX
    query = (
        "[out:json][timeout:%d];"
        'way["railway"~"^(subway|light_rail|monorail|rail|narrow_gauge)$"]'
        "(%f,%f,%f,%f);"
        "out tags geom;" % (OVERPASS_TIMEOUT, south, west, north, east)
    )
    for url in OVERPASS_MIRRORS:
        try:
            body = urllib.parse.urlencode({"data": query}).encode()
            # Overpass answers 406 to a request with no Accept header, and blocks bare client
            # strings, so both are set explicitly. This was the reason every mirror looked dead.
            req = urllib.request.Request(
                url,
                data=body,
                headers={
                    "User-Agent": "portfolio-astro/1.0 (Klang Valley transit map)",
                    "Accept": "application/json",
                },
            )
            with urllib.request.urlopen(req, timeout=OVERPASS_TIMEOUT + 30) as res:
                payload = json.loads(res.read())
            ways = []
            for el in payload.get("elements", []):
                geom = el.get("geometry") or []
                if len(geom) < 2:
                    continue
                ways.append(
                    {
                        "tags": el.get("tags", {}),
                        "points": [(g["lat"], g["lon"]) for g in geom],
                    }
                )
            if ways:
                print(f"  osm: {len(ways)} rail ways from {url.split('/')[2]}")
                return ways
            print(f"  osm: {url.split('/')[2]} answered with no ways, trying next")
        except Exception as exc:                      # noqa: BLE001 - any failure means "try the next"
            detail = str(exc)[:80] or type(exc).__name__
            print(f"  osm: {url.split('/')[2]} failed ({detail}), trying next")
    return None


def osm_via_pbf(path: pathlib.Path) -> list[dict]:
    """Read rail ways out of a Geofabrik extract. Needs pyosmium."""
    try:
        import osmium  # noqa: PLC0415 - optional dependency, only needed for this path
    except ImportError:
        print("  osm: pyosmium not installed, cannot read the extract")
        return []

    south, west, north, east = OSM_BBOX
    wanted = {"subway", "light_rail", "monorail", "rail", "narrow_gauge"}
    ways: list[dict] = []

    class Handler(osmium.SimpleHandler):
        def way(self, w):                              # noqa: N802 - pyosmium API
            tags = {t.k: t.v for t in w.tags}
            if tags.get("railway") not in wanted:
                return
            pts = []
            inside = False
            for n in w.nodes:
                if not n.location.valid():
                    continue
                lat, lon = n.location.lat, n.location.lon
                if south <= lat <= north and west <= lon <= east:
                    inside = True
                pts.append((lat, lon))
            if inside and len(pts) >= 2:
                ways.append({"tags": tags, "points": pts})

    try:
        Handler().apply_file(str(path), locations=True)
    except (RuntimeError, OSError) as exc:
        # A truncated or partial extract raises here (pyosmium reports "unexpected EOF").
        # A half-read file yields half the ways, which would silently mislabel heights, so it is
        # treated as no OSM at all rather than as partial truth.
        print(f"  osm: {path.name} could not be read ({exc})")
        return []
    print(f"  osm: {len(ways)} rail ways from {path.name}")
    return ways


def way_height(tags: dict[str, str]) -> tuple[str, float]:
    """How a way is drawn: ('tunnel'|'bridge'|'ground', metres)."""
    tunnel = tags.get("tunnel", "")
    if tunnel and tunnel != "no":
        return "tunnel", H_TUNNEL_DEEP
    if tags.get("bridge") or tags.get("embankment"):
        return "bridge", H_VIADUCT
    try:
        layer = int(tags.get("layer", "0"))
    except ValueError:
        layer = 0
    if layer > 0:
        return "bridge", H_VIADUCT
    if layer < 0:
        return "tunnel", H_TUNNEL_DEEP
    return "ground", H_AT_GRADE


def classify_points(
    points: list[tuple[float, float]], ways: list[dict], radius_m: float = 45.0
) -> list[tuple[str, float]]:
    """For each shape point, the drawing class of the nearest OSM way within `radius_m`.

    GTFS shapes and OSM ways are separate geometries that describe the same track. They are not
    identical, so a point is matched to the nearest way rather than projected onto one. 45 m is
    wider than the gap between a shape and its way and much narrower than the distance to the
    next parallel line.
    """
    if not ways:
        return [("ground", H_AT_GRADE)] * len(points)

    # Coarse grid so this stays linear instead of shapes×ways×vertices.
    cell = 0.002                                   # ~220 m; larger than the search radius
    grid: dict[tuple[int, int], list[int]] = defaultdict(list)
    for wi, way in enumerate(ways):
        for lat, lon in way["points"]:
            grid[(math.floor(lat / cell), math.floor(lon / cell))].append(wi)

    out: list[tuple[str, float]] = []
    for lat, lon in points:
        gi, gj = math.floor(lat / cell), math.floor(lon / cell)
        near = set()
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                near.update(grid.get((gi + di, gj + dj), ()))
        best, best_d = None, radius_m
        for wi in near:
            for wlat, wlon in ways[wi]["points"]:
                d = haversine_m(lat, lon, wlat, wlon)
                if d < best_d:
                    best, best_d = wi, d
        out.append(way_height(ways[best]["tags"]) if best is not None else ("ground", H_AT_GRADE))
    return out


# --------------------------------------------------------------------------- geometry

def build_direction(
    shape_points: list[tuple[float, float]],
    stop_latlon: list[tuple[float, float]],
    classes: list[tuple[str, float]],
) -> dict:
    """Project one shape, accumulate distance, map stops onto it, and find tunnel runs."""
    proj = [project(lat, lon) for lat, lon in shape_points]
    path = [[round(x, 1), round(y, 1), round(z, 1)] for (x, z), (_, y) in zip(proj, classes)]

    dist = [0.0]
    for i in range(1, len(shape_points)):
        dist.append(dist[-1] + haversine_m(*shape_points[i - 1], *shape_points[i]))
    dist = [round(d, 1) for d in dist]

    # Each stop: the nearest shape point. Cumulative distance at that index.
    stop_along = []
    cursor = 0
    for lat, lon in stop_latlon:
        best_i, best_d = cursor, float("inf")
        for i in range(cursor, len(shape_points)):
            d = haversine_m(lat, lon, *shape_points[i])
            if d < best_d:
                best_i, best_d = i, d
        cursor = best_i
        stop_along.append(dist[best_i])

    tunnels = []
    run_start = None
    for i, (kind, _) in enumerate(classes):
        if kind == "tunnel" and run_start is None:
            run_start = dist[i]
        elif kind != "tunnel" and run_start is not None:
            if dist[i] - run_start > 40:              # ignore a one-point blip
                tunnels.append([round(run_start, 1), round(dist[i], 1)])
            run_start = None
    if run_start is not None and dist[-1] - run_start > 40:
        tunnels.append([round(run_start, 1), round(dist[-1], 1)])

    # OSM splits a tunnel into a separate way at every change: a station box, a cross-passage, a
    # change of layer tag. One physical tunnel therefore arrives as a dozen short ranges with gaps of
    # a few metres between them. Joining anything separated by under 150 m turns that back into the
    # single tunnel a rider experiences.
    merged: list[list[float]] = []
    for start, end in tunnels:
        if merged and start - merged[-1][1] < 150:
            merged[-1][1] = end
        else:
            merged.append([start, end])
    tunnels = merged

    return {"path": path, "dist": dist, "stopAlong": stop_along, "tunnels": tunnels}


# Drawn deck height per line, metres: one height a line, so the track never steps between "grade" and
# "viaduct" (OSM tags station and platform ways differently from the deck between them, which made
# every station a bump). Only these three lines tunnel; everything else is elevated end to end.
DECK = {"AG": 8, "PH": 8, "KJ": 11, "KGL": 14, "PYL": 15, "MR": 10, "BRT": 9, "SA": 12}
TUNNEL_DEPTH = {"KJ": -20.0, "KGL": -28.0, "PYL": -28.0}  # default underground station depth
# Largest gap between OSM tunnel runs still one tunnel, metres. PYL's OSM runs break for ~2 km near
# Titiwangsa; KJ's elevated Pasar Seni stretch sits only ~2 km from its tunnel, so it needs less.
TUNNEL_JOIN = {"KJ": 1200, "KGL": 2500, "PYL": 2500}
# Publicly reported platform depths; every other underground depth is the line default (an estimate).
MEASURED_DEPTH = {("KGL", "Tun Razak Exchange"): -45.0, ("PYL", "Ampang Park"): -39.0, ("KJ", "Masjid Jamek"): -18.0}
RAMP = 250.0          # portal ramp length, metres each side of the portal
MIN_TUNNEL = 300.0    # shorter OSM tunnel runs are underpasses, not the line's tunnel


def smoothstep(t: float) -> float:
    t = min(1.0, max(0.0, t))
    return t * t * (3 - 2 * t)


def tidy_profile(line: str, geom: dict, stop_names: list[str]) -> None:
    """Replace the per-point OSM heights with one deck height and at most one tunnel, in place.

    The OSM classification is kept only for where the tunnel is; its height flicker is dropped.
    """
    deck = float(DECK.get(line, H_VIADUCT))
    # Join runs split by station boxes and cross-passages (TUNNEL_JOIN), then keep the longest:
    # the line's one real tunnel. Other OSM tunnel runs (underpasses, covered cuttings) are dropped.
    joined: list[list[float]] = []
    for a, b in geom["tunnels"] if line in TUNNEL_DEPTH else []:
        if joined and a - joined[-1][1] < TUNNEL_JOIN.get(line, 1200):
            joined[-1][1] = b
        else:
            joined.append([a, b])
    joined = [r for r in joined if r[1] - r[0] >= MIN_TUNNEL]
    tunnel = max(joined, key=lambda r: r[1] - r[0]) if joined else None
    geom["tunnels"] = [tunnel] if tunnel else []

    # Densify around the portals so a ramp is drawn as a ramp, not a step between two far points.
    if tunnel:
        zones = [(tunnel[0] - RAMP, tunnel[0] + RAMP), (tunnel[1] - RAMP, tunnel[1] + RAMP)]
        path, dist = [geom["path"][0]], [geom["dist"][0]]
        for i in range(1, len(geom["dist"])):
            a, b = geom["dist"][i - 1], geom["dist"][i]
            if b > a and any(a < z1 and b > z0 for z0, z1 in zones):
                n = int((b - a) // 20)
                for k in range(1, n + 1):
                    t = k * 20 / (b - a)
                    if t >= 1:
                        break
                    pa, pb = geom["path"][i - 1], geom["path"][i]
                    path.append([round(pa[0] + (pb[0] - pa[0]) * t, 1), 0, round(pa[2] + (pb[2] - pa[2]) * t, 1)])
                    dist.append(round(a + (b - a) * t, 1))
            path.append(geom["path"][i])
            dist.append(b)
        geom["path"], geom["dist"] = path, dist

    # Depth inside the tunnel: linear between underground stations, flat beyond the first/last one.
    default = TUNNEL_DEPTH.get(line, H_TUNNEL_DEEP)
    marks = [
        (along, MEASURED_DEPTH.get((line, name), default))
        for along, name in zip(geom["stopAlong"], stop_names)
        if tunnel and tunnel[0] <= along <= tunnel[1]
    ]

    def depth(a: float) -> float:
        if not marks:
            return default
        if a <= marks[0][0]:
            return marks[0][1]
        for (a0, d0), (a1, d1) in zip(marks, marks[1:]):
            if a <= a1:
                return d0 + (d1 - d0) * (a - a0) / ((a1 - a0) or 1)
        return marks[-1][1]

    for p, a in zip(geom["path"], geom["dist"]):
        if not tunnel or a <= tunnel[0] - RAMP or a >= tunnel[1] + RAMP:
            y = deck
        elif a < tunnel[0]:
            y = deck * (1 - smoothstep((a - (tunnel[0] - RAMP)) / RAMP))
        elif a > tunnel[1]:
            y = deck * smoothstep((a - tunnel[1]) / RAMP)
        else:
            # Into the depth over the first/last RAMP metres inside the portal.
            y = depth(a) * min(smoothstep((a - tunnel[0]) / RAMP), smoothstep((tunnel[1] - a) / RAMP))
        p[1] = round(y, 1)


def merge_stops(seq: list[str], stops_by_id: dict[str, dict]) -> list[dict]:
    """stops in line order, with the name cleaned the same way rel.json cleans it."""
    return [stops_by_id[s] for s in seq if s in stops_by_id]


# --------------------------------------------------------------------------- main

def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--pbf", type=pathlib.Path, help="local OSM extract instead of Overpass")
    ap.add_argument("--no-osm", action="store_true", help="skip OSM; every height becomes an estimate")
    args = ap.parse_args()

    print("gtfs: downloading rapid-rail-kl")
    z = fetch_gtfs(RAIL)

    routes = {r["route_id"]: r for r in rows(z, "routes.txt") if r.get("status", "valid") == "valid"}
    trips = rows(z, "trips.txt")
    stop_times = rows(z, "stop_times.txt")
    frequencies = rows(z, "frequencies.txt")
    shapes_raw = rows(z, "shapes.txt")
    stops_raw = rows(z, "stops.txt")

    # stops.txt carries the cleaned name and coordinates, using the same cleaner as shapes.py.
    # Import from station_names, never from shapes: that file is a script and writes public/data
    # as a side effect of being imported.
    sys.path.insert(0, str(pathlib.Path(__file__).parent))
    from station_names import station_name  # noqa: PLC0415 - sibling module, reused deliberately

    stops_by_id = {
        s["stop_id"]: {
            "id": s["stop_id"],
            "name": station_name(s["stop_name"]),
            "lat": round(float(s["stop_lat"]), 6),
            "lng": round(float(s["stop_lon"]), 6),
            "line": {"MRT": "KGL"}.get(s["route_id"], s["route_id"]),
            "oku": s.get("isOKU", "").lower() == "true",
        }
        for s in stops_raw
        if s.get("status", "valid") == "valid"
    }

    shapes: dict[str, list[tuple[str, float, float]]] = defaultdict(list)
    for r in shapes_raw:
        shapes[r["shape_id"]].append(
            (r["shape_pt_sequence"], float(r["shape_pt_lat"]), float(r["shape_pt_lon"]))
        )
    # shape_pt_sequence is a STRING in the feed. Sorting the tuples directly compares strings, so
    # '10' sorts before '9' and the path jumps across the city - a 46 km line measured 1,888 km.
    # Sort by the integer, always.
    shapes = {
        sid: [(lat, lon) for _, lat, lon in sorted(pts, key=lambda t: int(t[0]))]
        for sid, pts in shapes.items()
    }

    times: dict[str, list[dict[str, str]]] = defaultdict(list)
    for r in stop_times:
        times[r["trip_id"]].append(r)
    for v in times.values():
        v.sort(key=lambda r: int(r["stop_sequence"]))

    freq: dict[str, list[dict[str, str]]] = defaultdict(list)
    for r in frequencies:
        freq[r["trip_id"]].append(r)

    # ---- OSM
    # A build must never replace real heights with estimates just because a third party is down.
    # Overpass is intermittent; when it fails this run, the previous file is left exactly as it is
    # rather than being overwritten with estimates. That keeps a good dataset good across retries.
    ways: list[dict] = []
    if not args.no_osm:
        # Fresh data first, cache second, previous output third. A cache is better than estimates,
        # and the previous output is better than overwriting good heights with estimates - Overpass
        # is at capacity often enough that a build depending on it being up fails at random.
        ways = (osm_via_pbf(args.pbf) if args.pbf else osm_via_overpass()) or []
        if ways and not args.pbf:
            osm_to_cache(ways)
        if not ways:
            ways = osm_from_cache() or []
        if not ways and OUT.exists():
            try:
                previous = json.loads(OUT.read_text())
            except (OSError, ValueError):
                previous = None
            if previous and previous.get("heightsFrom") == "osm":
                print("  osm: no fresh data and no cache - the existing file already has OSM")
                print("       heights, so it is left untouched rather than downgraded")
                return 0
        if not ways:
            print("  osm: unavailable, heights will be estimated")

    # ---- build
    lines_out = []
    for route_id, route in sorted(routes.items()):
        line_trips = [t for t in trips if t["route_id"] == route_id]
        if not line_trips:
            continue

        # One direction per (headsign, shape). GTFS gives several trips per direction that differ
        # only by service day; the shape and stop order are the same, so they collapse.
        directions = []
        seen: set[tuple[str, str]] = set()
        for t in line_trips:
            key = (t["trip_headsign"], t["shape_id"])
            if key in seen:
                continue
            seen.add(key)

            shape_id = t["shape_id"]
            shape_points = shapes.get(shape_id)
            if not shape_points:
                continue

            trip_stops = times.get(t["trip_id"], [])
            seq = [r["stop_id"] for r in trip_stops]
            if not seq or any(sid not in stops_by_id for sid in seq):
                continue
            stop_latlon = [(stops_by_id[sid]["lat"], stops_by_id[sid]["lng"]) for sid in seq]

            classes = classify_points(shape_points, ways)
            geom = build_direction(shape_points, stop_latlon, classes)
            tidy_profile(route_id, geom, [stops_by_id[sid]["name"] for sid in seq])

            # timetable: one entry per service, built from a representative trip per service
            services = {}
            for trip in [x for x in line_trips if x["shape_id"] == shape_id and x["trip_headsign"] == t["trip_headsign"]]:
                svc = SERVICES.get(trip["service_id"])
                if not svc:
                    continue
                st = times.get(trip["trip_id"], [])
                if not st:
                    continue
                # Offsets are measured from the first DEPARTURE. The first arrival equals it in
                # most feeds, but not all - and an offset of -18 s at stop 1 would mean a train
                # that leaves before it arrives.
                t0 = hms(st[0]["departure_time"])
                if t0 is None:
                    continue
                stops_offsets = []
                for r in st:
                    arr = hms(r["arrival_time"])
                    dep = hms(r["departure_time"])
                    if arr is None or dep is None:
                        continue
                    stops_offsets.append([arr - t0, dep - t0])
                windows = []
                for f in freq.get(trip["trip_id"], []):
                    s, e = hms(f["start_time"]), hms(f["end_time"])
                    h = int(f["headway_secs"])
                    if s is None or e is None or h < 1:
                        continue
                    windows.append([s, e, h])
                if not windows:
                    # no frequencies.txt entry: one scheduled train, as a one-second window
                    windows.append([t0, t0 + 1, 1])
                services[svc] = {"stops": stops_offsets, "windows": windows}

            directions.append(
                {
                    "headsign": t["trip_headsign"],
                    "path": geom["path"],
                    "dist": geom["dist"],
                    "stopIds": seq,
                    "stopAlong": geom["stopAlong"],
                    "tunnels": geom["tunnels"],
                    "services": services,
                }
            )

        if not directions:
            continue

        # stations: one record per stop id on this line, with a projected position and a height
        seen_stops: set[str] = set()
        stations = []
        for d in directions:
            for i, sid in enumerate(d["stopIds"]):
                if sid in seen_stops or sid not in stops_by_id:
                    continue
                seen_stops.add(sid)
                s = stops_by_id[sid]
                x, z = project(s["lat"], s["lng"])
                along = d["stopAlong"][i]
                # the drawn height at that point on the path
                y = H_AT_GRADE
                for j, dv in enumerate(d["dist"]):
                    if dv >= along:
                        y = d["path"][j][1]
                        break
                stations.append(
                    {
                        "id": sid,
                        "name": s["name"],
                        "x": round(x, 1),
                        "z": round(z, 1),
                        "y": round(y, 1),
                        "under": y < -3,
                        "oku": s["oku"],
                    }
                )

        lines_out.append(
            {
                "id": route_id,
                "short": route["route_short_name"],
                "name": route["route_long_name"],
                "ends": route.get("route_desc", ""),
                "color": "#" + route["route_color"].lstrip("#"),
                "mode": route.get("category", "").lower() or "rail",
                "directions": directions,
                "stations": stations,
            }
        )
        print(
            f"  {route['route_short_name']:5} {len(directions)} dirs, "
            f"{len(stations)} stations, "
            f"{sum(len(d['tunnels']) for d in directions)} tunnel runs, "
            f"{len(directions[0]['path'])} path pts"
        )

    net = {
        "origin": {
            "lat": ORIGIN_LAT,
            "lng": ORIGIN_LON,
            "mPerDegLat": M_PER_DEG_LAT,
            "mPerDegLon": M_PER_DEG_LON,
        },
        "generated": __import__("datetime").date.today().isoformat(),
        "attribution": "data.gov.my (CC BY 4.0); © OpenStreetMap contributors (ODbL)",
        "heightsFrom": "osm" if ways else "estimated",
        "lines": lines_out,
    }

    OUT.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(net, separators=(",", ":"), ensure_ascii=False)
    OUT.write_text(text)
    print(
        f"rel3d: {len(lines_out)} lines, "
        f"{sum(len(l['stations']) for l in lines_out)} stations, "
        f"{sum(len(l['directions']) for l in lines_out)} directions, "
        f"{sum(len(d['tunnels']) for l in lines_out for d in l['directions'])} tunnel runs, "
        f"{len(text) / 1024:.0f} KB"
    )
    print(f"  sha256 {hashlib.sha256(text.encode()).hexdigest()[:16]}")
    if not ways:
        print("  NOTE: heights are estimated. Re-run when OSM is reachable.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
