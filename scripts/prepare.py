"""Liest den MVV-GTFS-Feed und speichert ein kompaktes Netz fuer das Stadtgebiet Muenchen.

Ausgabe: data/net.pkl mit
  stations: {station_id: (name, lat, lon)}
  stop2station: {stop_id: station_id}
  routes: {route_id: (short_name, route_type)}
  trips: {trip_id: (route_id, service_id, headsign)}
  trip_stops: {trip_id: [(station_id, arr_sec, dep_sec), ...]}
  calendar / calendar_dates
"""
import csv, pickle, sys, os
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
G = os.path.join(ROOT, "data", "raw", "gtfs")
PREFIX = "de:09162:"  # Landeshauptstadt Muenchen


def rd(name):
    f = open(os.path.join(G, name), encoding="utf-8-sig", newline="")
    return csv.DictReader(f)


def sec(t):
    h, m, s = t.split(":")
    return int(h) * 3600 + int(m) * 60 + int(s)


stations, stop2station, platforms = {}, {}, {}
for r in rd("stops.txt"):
    sid = r["stop_id"]
    if not sid.startswith(PREFIX):
        continue
    parent = r["parent_station"] or sid
    stop2station[sid] = parent
    platforms[sid] = (r["stop_name"], float(r["stop_lat"]), float(r["stop_lon"]), r["platform_code"])
    if r["location_type"] == "1" or parent == sid:
        stations[parent] = (r["stop_name"], float(r["stop_lat"]), float(r["stop_lon"]))

routes = {r["route_id"]: (r["route_short_name"], int(r["route_type"])) for r in rd("routes.txt")}
trips = {r["trip_id"]: (r["route_id"], r["service_id"], r["trip_headsign"]) for r in rd("trips.txt")}

trip_stops = defaultdict(list)
n = 0
for r in rd("stop_times.txt"):
    n += 1
    st = stop2station.get(r["stop_id"])
    if st is None:
        continue
    a = r["arrival_time"] or r["departure_time"]
    d = r["departure_time"] or r["arrival_time"]
    trip_stops[r["trip_id"]].append((int(r["stop_sequence"]), st, r["stop_id"], sec(a), sec(d),
                                     r["pickup_type"] == "1", r["drop_off_type"] == "1"))
print("stop_times gelesen:", n, file=sys.stderr)

ts = {}
for tid, lst in trip_stops.items():
    lst.sort()
    if len(lst) >= 2:
        ts[tid] = [(s, a, d, nopick, nodrop, pl) for _, s, pl, a, d, nopick, nodrop in lst]
trips = {k: v for k, v in trips.items() if k in ts}
used_routes = {v[0] for v in trips.values()}
routes = {k: v for k, v in routes.items() if k in used_routes}

cal = {r["service_id"]: r for r in rd("calendar.txt")}
cal_dates = defaultdict(dict)
for r in rd("calendar_dates.txt"):
    cal_dates[r["service_id"]][r["date"]] = r["exception_type"]

with open(os.path.join(ROOT, "data", "net.pkl"), "wb") as f:
    pickle.dump(dict(stations=stations, stop2station=stop2station, platforms=platforms, routes=routes, trips=trips,
                     trip_stops=ts, calendar=cal, calendar_dates=dict(cal_dates)), f)
print("Stationen", len(stations), "Fahrten", len(ts), "Linien", len(routes), file=sys.stderr)
