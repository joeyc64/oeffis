// Gemeinsame Hilfen fuer routing.test.js und fall.js (werden von run.sh davor geladen)

const data = JSON.parse(readText("app/data/timetable.json"));
const router = new Router(data), planner = new Planner(router, CONFIG);
const WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const hm = (s) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };
const D = (id) => CONFIG.destinations.find((d) => d.id === id);
const line = (j) => j.legs.filter((l) => l.type === "ride").map((l) => `${l.line} ${fmt(l.dep)} ${l.from}→${l.to}`).join(" | ");
const desc = (j) => `los ${fmt(j.leave)} an ${fmt(j.arrive)}, ${j.transfers}× um, Geh ${j.f.walk}'  ${line(j)}`;

// Jede Verbindung muss in sich stimmig sein
function sane(fail, j, t, window, arriveBy) {
  if (!arriveBy && (j.leave < t || j.leave > t + window)) fail(`Losgehen ausserhalb des Fensters: ${desc(j)}`);
  if (arriveBy && j.arrive > t) fail(`Ankunft nach ${fmt(t)}: ${desc(j)}`);
  if (j.transfers !== j.rides.length - 1) fail(`Umstiege falsch gezaehlt: ${desc(j)}`);
  let time = j.leave;
  for (const l of j.legs) {
    if (l.type === "ride") {
      if (l.dep < time) fail(`Fahrt startet vor Ankunft: ${desc(j)}`);
      if (l.arr < l.dep) fail(`Ankunft vor Abfahrt: ${desc(j)}`);
      time = l.arr;
    } else time += l.min;
  }
  if (time !== j.arrive) fail(`Ankunftszeit passt nicht zu den Teilstrecken: ${desc(j)}`);
  for (const x of j.f.xfers) if (x.wait < CONFIG.rules.changeTime && x.kind !== 2)
    fail(`Umstieg kuerzer als Umsteigezeit: ${desc(j)}`);
}

// Vollstaendigkeit: jede Start-/Ziel-Haltestelle einzeln, jede Minute, verschiedene ausgeschlossene
// Verkehrsmittel (alte, einfache Suche). Keine Referenz-Verbindung darf besser sein als alle gefundenen.
const KEYS = ["avoid", "busLate", "sbahn", "transfers", "walk", "risky"];
function complete(fail, opts, q, t, window) {
  const V = [[], ["bus"], ["sbahn"], ["tram"], ["ubahn"], ["bus", "sbahn"], ["tram", "bus"], ["ubahn", "bus"], ["tram", "sbahn"]];
  const ref = new Map();
  for (const o of q.from) for (const d of q.to) {
    const O = planner.resolve([o]), T = planner.resolve([d]);
    for (const ex of V) {
      const allow = (m) => !ex.includes(m === "zug" ? "sbahn" : m);
      for (let tt = t; tt <= t + window; tt++)
        for (const j of router.search({ date: q.date, t: tt, origins: O, targets: T, allow, maxRounds: 5 }))
          if (j.leave >= t && j.leave <= t + window && !ref.has(j.key)) ref.set(j.key, j);
    }
  }
  let missing = 0;
  for (const r of ref.values()) {
    r.f = planner.features(r, q.avoid);
    const covered = opts.some((j) => j.leave >= r.leave && j.arrive <= r.arrive && KEYS.every((k) => j.f[k] <= r.f[k]));
    if (!covered) { missing++; if (missing <= 3) fail(`nicht gefunden: ${desc(r)}`); }
  }
  return [ref.size, missing];
}

// Testfall aus der App (Code OEF1:...) -> Abfrage wie in der App
function fallQuery(o) {
  const date = new Date(o.d + "T00:00:00");
  const stops = (a) => a.map(([name, walk]) => ({ name, walk }));
  return { date, t: o.t, arrive: !!o.a, from: stops(o.from), to: stops(o.to), avoid: o.av || [],
           label: `${WD[(date.getDay() + 6) % 7]} ${o.d.slice(8)}.${o.d.slice(5, 7)}. ${fmt(o.t)} ` +
                  `${o.start ? o.start + " → " + o.ziel : o.dir === "out" ? "Zuhause → " + o.ziel : o.ziel + " → Zuhause"}${o.a ? " (Ankunft bis)" : ""}` };
}

// wie die App rechnet: Verbindungen + Empfehlung (+ Protokoll der Rangfolge)
function runQuery(q, now = null, trace = null) {
  if (q.arrive) {
    let opts = planner.arriveBy(q);
    if (now != null) opts = opts.filter((j) => j.leave - now >= -1);   // App zeigt nur noch erreichbare
    return { opts, rec: planner.recommendArrive(opts, trace) };
  }
  const opts = planner.options({ ...q, window: 60 });
  return { opts, rec: planner.recommend(opts, q.t, 20, trace) };
}
