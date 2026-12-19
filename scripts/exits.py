"""Ordnet jedem U-/S-Bahn-Ausgang (OpenStreetMap) die naechste benannte Strasse zu.
Ausgabe: data/exits.json  [[lat, lon, strasse, ref, abstand_m, rollstuhl], ...]
"""
import json, math, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
O = os.path.join(ROOT, "data", "raw", "osm")
ent = json.load(open(os.path.join(O, "entrances.json"), encoding="utf-8"))["elements"]
ways = json.load(open(os.path.join(O, "streets.json"), encoding="utf-8"))["elements"]
SKIP = {"platform", "corridor", "elevator", "steps", "service", "proposed", "construction"}

def xy(lat, lon, lat0):
    return (lon * 111320 * math.cos(math.radians(lat0)), lat * 110540)

def seg_dist(p, a, b):
    ax, ay = a; bx, by = b; px, py = p
    dx, dy = bx - ax, by - ay
    L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))

segs = []
for w in ways:
    t = w.get("tags", {})
    if t.get("highway") in SKIP or "geometry" not in w or t.get("indoor") or t.get("level", "0").startswith("-"):
        continue
    g = w["geometry"]
    for i in range(len(g) - 1):
        segs.append((t["name"], t.get("highway"), (g[i]["lat"], g[i]["lon"]), (g[i + 1]["lat"], g[i + 1]["lon"])))

out = []
for e in ent:
    t = e.get("tags", {})
    if t.get("level", "0").startswith("-") or t.get("indoor") == "yes":
        continue  # Zugaenge im Untergeschoss (z.B. Sperrengeschoss) sind keine Strassenausgaenge
    p = xy(e["lat"], e["lon"], e["lat"])
    best = (1e9, None)
    for name, hw, a, b in segs:
        if abs(a[0] - e["lat"]) > 0.001 or abs(a[1] - e["lon"]) > 0.0015:
            continue
        d = seg_dist(p, xy(*a, e["lat"]), xy(*b, e["lat"]))
        if hw in ("footway", "path", "cycleway"):
            d += 10  # Strassen und Plaetze bevorzugen
        if d < best[0]:
            best = (d, name)
    out.append([round(e["lat"], 6), round(e["lon"], 6), best[1] if best[0] <= 40 else None,
                t.get("ref"), round(best[0]), t.get("wheelchair") == "yes"])

json.dump(out, open(os.path.join(ROOT, "data", "exits.json"), "w", encoding="utf-8"), ensure_ascii=False)
named = sum(1 for x in out if x[2])
print(f"{len(out)} Ausgaenge, {named} mit Strassenname ({100*named//len(out)} %)")
