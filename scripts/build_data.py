"""Exportiert den Fahrplan des Stadtgebiets als kompaktes JSON fuer die Web-App.

Aufruf: python3 scripts/build_data.py [YYYY-MM-DD Startdatum, Standard: heute]
"""
import sys, os, re, json, math, datetime as dt
from collections import defaultdict
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from netlib import load, ROOT

net = load()
feed_end = max(r["end_date"] for r in net["calendar"].values())
start = dt.date.fromisoformat(sys.argv[1]) if len(sys.argv) > 1 else dt.date.today()
start -= dt.timedelta(days=1)  # Vortag wegen Fahrten nach Mitternacht
end = dt.date(int(feed_end[:4]), int(feed_end[4:6]), int(feed_end[6:]))
ndays = (end - start).days + 1
dates = [start + dt.timedelta(d) for d in range(ndays)]
DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]

# Dienste -> Bitstring ueber alle Tage
service_bits = {}
for sid in set(net["calendar"]) | set(net["calendar_dates"]):
    r = net["calendar"].get(sid)
    ex = net["calendar_dates"].get(sid, {})
    bits = []
    for d in dates:
        ds = d.strftime("%Y%m%d")
        on = bool(r and r["start_date"] <= ds <= r["end_date"] and r[DAYS[d.weekday()]] == "1")
        if ex.get(ds) == "1":
            on = True
        elif ex.get(ds) == "2":
            on = False
        bits.append("1" if on else "0")
    s = "".join(bits)
    if "1" in s:
        service_bits[sid] = s

TYPE = {0: "tram", 900: "tram", 1: "ubahn", 400: "ubahn", 2: "sbahn", 109: "sbahn", 100: "sbahn",
        3: "bus", 700: "bus", 4: "ferry"}

st_ids = sorted(net["stations"])
st_idx = {s: i for i, s in enumerate(st_ids)}
svc_list, svc_idx = [], {}
patterns = {}
for tid, stops in net["trip_stops"].items():
    rid, sid, hs = net["trips"][tid]
    if sid not in service_bits:
        continue
    # aufeinanderfolgende gleiche Stationen zusammenfassen
    # Eintrag: [Station, Ankunft, Abfahrt, Bussteig Ankunft, Bussteig Abfahrt]
    seq = []
    for s, a, d, _np, _nd, pl in stops:
        if seq and seq[-1][0] == s:
            seq[-1][2] = d
            seq[-1][4] = pl
        else:
            seq.append([s, a, d, pl, pl])
    if len(seq) < 2:
        continue
    t0 = seq[0][2]
    key = (rid, hs, tuple(x[0] for x in seq), tuple(x[3] for x in seq), tuple(x[4] for x in seq))
    prof = tuple(v for x in seq for v in (x[1] - t0, x[2] - t0))
    p = patterns.setdefault(key, {"profiles": {}, "trips": []})
    pi = p["profiles"].setdefault(prof, len(p["profiles"]))
    if sid not in svc_idx:
        svc_idx[sid] = len(svc_list)
        svc_list.append(sid)
    p["trips"].append((t0, pi, svc_idx[sid]))

out_patterns = []
pl_ids, pl_idx = [], {}
def plat(pid):
    if pid not in pl_idx:
        pl_idx[pid] = len(pl_ids)
        pl_ids.append(pid)
    return pl_idx[pid]

for (rid, hs, sts, pa, pd), p in patterns.items():
    name, rtype = net["routes"][rid]
    mode = TYPE.get(rtype, "bus")
    # Im MVV-Feed sind S-Bahnen als route_type 0 (Tram) eingetragen -> nach Liniennamen korrigieren
    if re.match(r"^S\d", name):
        mode = "sbahn"
    elif re.match(r"^(RB|RE|IC|EC|ICE|BRB|M|ALX)\b", name) or rtype == 2:
        mode = "zug"
    trips = sorted(p["trips"])
    profs = [None] * len(p["profiles"])
    for prof, i in p["profiles"].items():
        profs[i] = [v // 60 for v in prof]  # Minuten genuegen
    out_patterns.append({"n": name, "m": mode, "h": hs,
                         "s": [st_idx[s] for s in sts], "p": profs,
                         "qa": [plat(x) for x in pa], "qd": [plat(x) for x in pd],
                         "t": [[t0 // 60, pi, si] for t0, pi, si in trips]})

# Fusswege zwischen nahen Stationen
coords = [net["stations"][s] for s in st_ids]
def dist(a, b):
    la = math.radians((a[1] + b[1]) / 2)
    dx = (a[2] - b[2]) * 111320 * math.cos(la)
    dy = (a[1] - b[1]) * 110540
    return math.hypot(dx, dy)
foot = []
for i in range(len(coords)):
    for j in range(i + 1, len(coords)):
        d = dist(coords[i], coords[j])
        if d <= 450:
            m = 2 + math.ceil(d * 1.3 / 75)  # 75 m/min, Umwegfaktor 1.3, 2 min Puffer
            foot.append([i, j, m])

data = {"generated": dt.datetime.now().isoformat(timespec="minutes"),
        "start": start.isoformat(), "days": ndays,
        "stations": [[c[0], round(c[1], 5), round(c[2], 5)] for c in coords],
        "services": [service_bits[s] for s in svc_list],
        "patterns": out_patterns, "foot": foot,
        # Bussteige/Gleise: [lat, lon, Bezeichnung]
        "platforms": [[round(net["platforms"][x][1], 6), round(net["platforms"][x][2], 6),
                       net["platforms"][x][3]] for x in pl_ids]}
# U-/S-Bahn-Ausgaenge (aus OpenStreetMap, siehe scripts/exits.py): [lat, lon, Strasse]
ex_path = os.path.join(ROOT, "data", "exits.json")
if os.path.exists(ex_path):
    data["exits"] = [[e[0], e[1], e[2]] for e in json.load(open(ex_path, encoding="utf-8"))]
    data["exits_source"] = "© OpenStreetMap-Mitwirkende (ODbL)"

path = os.path.join(ROOT, "app", "data", "timetable.json")
with open(path, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
print(f"{len(out_patterns)} Muster, {sum(len(p['t']) for p in out_patterns)} Fahrten, "
      f"{len(foot)} Fusswege, {ndays} Tage ab {start} -> {path} ({os.path.getsize(path)//1024} KB)")
