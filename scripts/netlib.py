import pickle, os, datetime as dt

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]


def load():
    with open(os.path.join(ROOT, "data", "net.pkl"), "rb") as f:
        return pickle.load(f)


def active_services(net, date):
    ds = date.strftime("%Y%m%d")
    wd = DAYS[date.weekday()]
    act = set()
    for sid, r in net["calendar"].items():
        if r["start_date"] <= ds <= r["end_date"] and r[wd] == "1":
            act.add(sid)
    for sid, ex in net["calendar_dates"].items():
        e = ex.get(ds)
        if e == "1":
            act.add(sid)
        elif e == "2":
            act.discard(sid)
    return act


def station_by_name(net, name):
    return [k for k, v in net["stations"].items() if v[0] == name]


def hhmm(s):
    s = int(s)
    return f"{s // 3600 % 24:02d}:{s % 3600 // 60:02d}"
