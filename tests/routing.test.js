// Automatischer Test der Verbindungssuche. Start: tests/run.sh  (siehe dort)
// Erwartet: CONFIG, Router, Planner, fmt, readText(pfad), out(text) aus dem Vorspann von run.sh.

const data = JSON.parse(readText("app/data/timetable.json"));
const router = new Router(data), planner = new Planner(router, CONFIG);
const full = typeof ARGS !== "undefined" && ARGS.includes("--voll");

// Testtage relativ zum Fahrplan, damit der Test nach jedem Fahrplan-Update laeuft:
// die erste volle Woche nach Fahrplanbeginn (Montag = 0 ... Sonntag = 6)
const day = (wd) => {
  const d = new Date(data.start + "T00:00:00");
  d.setDate(d.getDate() + 7);
  while ((d.getDay() + 6) % 7 !== 0) d.setDate(d.getDate() + 1);
  d.setDate(d.getDate() + wd);
  return d;
};
const WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const hm = (s) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };

// [Wochentag, Uhrzeit, Richtung, Ziel, "an" = Ankunft bis]
const CASES = [
  [1, "08:30", "hin", "odeon"], [1, "14:00", "hin", "odeon"], [5, "19:00", "hin", "oper"],
  [1, "22:30", "zurück", "odeon"], [1, "10:00", "hin", "ost"], [4, "18:15", "hin", "sap"],
  [4, "22:15", "zurück", "sap"], [6, "23:30", "zurück", "backstage"], [0, "17:30", "hin", "werk"],
  [6, "15:00", "hin", "hdk"], [2, "07:45", "hin", "sendling"], [3, "12:00", "zurück", "isartor"],
  [5, "01:00", "zurück", "oper"], [2, "19:30", "hin", "backstage", "an"], [4, "09:00", "hin", "hdk", "an"],
];

const errors = [];
const fail = (c, msg) => errors.push(`${c}: ${msg}`);
const D = (id) => CONFIG.destinations.find((d) => d.id === id);
const line = (j) => j.legs.filter((l) => l.type === "ride").map((l) => `${l.line} ${fmt(l.dep)} ${l.from}→${l.to}`).join(" | ");
const desc = (j) => `los ${fmt(j.leave)} an ${fmt(j.arrive)}, ${j.transfers}× um, Geh ${j.f.walk}'  ${line(j)}`;

// ---- 1. Jede Verbindung muss in sich stimmig sein ----
function sane(c, j, t, window, arriveBy) {
  if (!arriveBy && (j.leave < t || j.leave > t + window)) fail(c, `Losgehen ausserhalb des Fensters: ${desc(j)}`);
  if (arriveBy && j.arrive > t) fail(c, `Ankunft nach ${fmt(t)}: ${desc(j)}`);
  if (j.transfers !== j.rides.length - 1) fail(c, `Umstiege falsch gezaehlt: ${desc(j)}`);
  let time = j.leave;
  for (const l of j.legs) {
    if (l.type === "ride") {
      if (l.dep < time) fail(c, `Fahrt startet vor Ankunft: ${desc(j)}`);
      if (l.arr < l.dep) fail(c, `Ankunft vor Abfahrt: ${desc(j)}`);
      time = l.arr;
    } else time += l.min;
  }
  if (time !== j.arrive) fail(c, `Ankunftszeit passt nicht zu den Teilstrecken: ${desc(j)}`);
  for (const x of j.f.xfers) if (x.wait < CONFIG.rules.changeTime && x.kind !== 2)
    fail(c, `Umstieg kuerzer als Umsteigezeit: ${desc(j)}`);
}

// ---- 2. Vollstaendigkeit: Vergleich mit erschoepfender Einzelsuche ----
// Referenz: jede Start-/Ziel-Haltestelle einzeln, jede Minute, verschiedene ausgeschlossene
// Verkehrsmittel (alte, einfache Suche). Keine Referenz-Verbindung darf besser sein als alle gefundenen.
const KEYS = ["avoid", "busLate", "sbahn", "transfers", "walk", "risky"];
function complete(c, opts, q, t, window) {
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
    if (!covered) { missing++; if (missing <= 3) fail(c, `nicht gefunden: ${desc(r)}`); }
  }
  return [ref.size, missing];
}

// ---- 3. Empfehlungen als Uebersicht (Vergleich mit tests/erwartet.txt durch run.sh) ----
let report = "", totalMs = 0;
for (const [wd, time, dir, id, mode] of CASES) {
  const dest = D(id), date = day(wd), t = hm(time), arriveBy = mode === "an";
  const c = `${WD[wd]} ${time} ${dir === "hin" ? "→ " + dest.label : dest.label + " →"}${arriveBy ? " (Ankunft bis)" : ""}`;
  const q = { date, t, from: dir === "hin" ? CONFIG.home.stops : dest.stops,
              to: dir === "hin" ? dest.stops : CONFIG.home.stops,
              avoid: dir === "hin" ? dest.outAvoid || [] : dest.returnAvoid || [] };
  const t0 = Date.now();
  const opts = arriveBy ? planner.arriveBy(q) : planner.options({ ...q, window: 60 });
  const rec = arriveBy ? planner.recommendArrive(opts) : planner.recommend(opts, t);
  const ms = Date.now() - t0; totalMs += ms;
  if (ms > 1500) fail(c, `zu langsam: ${ms} ms`);
  if (!rec) fail(c, "keine Empfehlung");
  for (const j of opts) sane(c, j, t, 60, arriveBy);
  let info = "";
  if (full && !arriveBy) {
    const [n, miss] = complete(c, opts, q, t, 30);
    info = `  [Referenz ${n}, fehlend ${miss}]`;
  }
  out(`${c}: ${opts.length} Verbindungen, ${ms} ms${info}`);
  report += `${c}\n  ★ ${rec ? desc(rec) + "\n    → " + rec.why : "–"}\n`;
}
out(`\nGesamt ${totalMs} ms`);
out("---EMPFEHLUNGEN---\n" + report + "---ENDE---");
out(errors.length ? `\nFEHLER (${errors.length}):\n` + errors.join("\n") : "\nKeine Fehler.");
if (errors.length) throw new Error(errors.length + " Fehler");
