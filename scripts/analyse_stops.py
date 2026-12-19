"""Welche Linien fahren an unseren Haltestellen, wohin und wie oft?"""
import sys, datetime as dt
from collections import defaultdict
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from netlib import *

net = load()
HOME = ["Moselstraße", "Schwarzwaldstraße", "Pühnstraße", "Friedrich-Eckart-Straße",
        "Riedenburger Straße", "Böhmerwaldplatz", "Richard-Strauss-Straße"]
DATES = {"Werktag (Di 12.1.27)": dt.date(2027, 1, 12), "Samstag (16.1.27)": dt.date(2027, 1, 16),
         "Sonntag (17.1.27)": dt.date(2027, 1, 17)}
BANDS = [(5, 9), (9, 16), (16, 20), (20, 24), (24, 29)]
TYPE = {0: "Tram", 1: "U-Bahn", 2: "S-Bahn/Zug", 3: "Bus", 700: "Bus", 900: "Tram"}

for label, d in DATES.items():
    act = active_services(net, d)
    print(f"\n######## {label}")
    for hn in HOME:
        st = set(station_by_name(net, hn))
        deps = defaultdict(list)
        for tid, (rid, sid, hs) in net["trips"].items():
            if sid not in act:
                continue
            stops = net["trip_stops"][tid]
            for i, (s, a, dp, nopick, nodrop, *_) in enumerate(stops[:-1]):
                if s in st and not nopick:
                    name, rt = net["routes"][rid]
                    deps[(TYPE.get(rt, rt), name, hs)].append(dp)
        print(f"\n== {hn}")
        for k in sorted(deps):
            v = sorted(deps[k])
            row = []
            for b0, b1 in BANDS:
                x = [t for t in v if b0 * 3600 <= t < b1 * 3600]
                if len(x) >= 2:
                    gaps = sorted(x[i + 1] - x[i] for i in range(len(x) - 1))
                    row.append(f"{b0:02d}-{b1 % 24:02d}h: {len(x):3d} (~{gaps[len(gaps)//2]//60}')")
                else:
                    row.append(f"{b0:02d}-{b1 % 24:02d}h: {len(x):3d}       ")
            print(f"  {k[0]:6s} {k[1]:5s} → {k[2][:28]:28s} {hhmm(v[0])}-{hhmm(v[-1])}  " + " | ".join(row))
