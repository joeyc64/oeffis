// Automatischer Test der Verbindungssuche. Start: tests/run.sh  (siehe dort)
// Erwartet: CONFIG, Router, Planner, Testfall, fmt aus app/, Hilfen aus tests/helpers.js, readText/out/ARGS aus run.sh.

const full = ARGS.includes("--voll");

// Testtage relativ zum Fahrplan, damit der Test nach jedem Fahrplan-Update laeuft:
// die erste volle Woche nach Fahrplanbeginn (Montag = 0 ... Sonntag = 6)
const day = (wd) => {
  const d = new Date(data.start + "T00:00:00");
  d.setDate(d.getDate() + 7);
  while ((d.getDay() + 6) % 7 !== 0) d.setDate(d.getDate() + 1);
  d.setDate(d.getDate() + wd);
  return d;
};

// [Wochentag, Uhrzeit, Richtung, Ziel, "an" = Ankunft bis]
const CASES = [
  [1, "08:30", "hin", "odeon"], [1, "14:00", "hin", "odeon"], [5, "19:00", "hin", "oper"],
  [1, "22:30", "zurück", "odeon"], [1, "10:00", "hin", "ost"], [4, "18:15", "hin", "sap"],
  [4, "22:15", "zurück", "sap"], [6, "23:30", "zurück", "backstage"], [0, "17:30", "hin", "werk"],
  [6, "15:00", "hin", "hdk"], [2, "07:45", "hin", "sendling"], [3, "12:00", "zurück", "isartor"],
  [5, "01:00", "zurück", "oper"], [2, "19:30", "hin", "backstage", "an"], [4, "09:00", "hin", "hdk", "an"],
];

const errors = [];
const failer = (c) => (msg) => errors.push(`${c}: ${msg}`);

// ---- 3. Empfehlungen als Uebersicht (Vergleich mit tests/erwartet.txt durch run.sh) ----
let report = "", totalMs = 0;
function check(c, q, now) {
  const t0 = Date.now();
  const { opts, rec } = runQuery(q, now);
  const ms = Date.now() - t0; totalMs += ms;
  const fail = failer(c);
  if (ms > 1500) fail(`zu langsam: ${ms} ms`);
  if (!rec) fail("keine Empfehlung");
  for (const j of opts) sane(fail, j, q.t, 60, q.arrive);
  let info = "";
  if (full && !q.arrive) {
    const [n, miss] = complete(fail, opts, q, q.t, 30);
    info = `  [Referenz ${n}, fehlend ${miss}]`;
  }
  out(`${c}: ${opts.length} Verbindungen, ${ms} ms${info}`);
  return rec;
}

for (const [wd, time, dir, id, mode] of CASES) {
  const dest = D(id), arriveBy = mode === "an";
  const c = `${WD[wd]} ${time} ${dir === "hin" ? "→ " + dest.label : dest.label + " →"}${arriveBy ? " (Ankunft bis)" : ""}`;
  const q = { date: day(wd), t: hm(time), arrive: arriveBy,
              from: dir === "hin" ? CONFIG.home.stops : dest.stops,
              to: dir === "hin" ? dest.stops : CONFIG.home.stops,
              avoid: dir === "hin" ? dest.outAvoid || [] : dest.returnAvoid || [] };
  const rec = check(c, q, null);
  report += `${c}\n  ★ ${rec ? desc(rec) + "\n    → " + rec.why : "–"}\n`;
}

// ---- 4. Gespeicherte Faelle aus der App (tests/faelle.json), solange der Fahrplan sie abdeckt ----
const FAELLE = JSON.parse(readText("tests/faelle.json"));
for (const fl of FAELLE) {
  const o = Testfall.decode(fl.code), q = fallQuery(o);
  const c = `Fall ${q.label}`;
  if (!router.coversDate(q.date)) { out(`${c}: übersprungen (Datum nicht mehr im Fahrplan)`); continue; }
  const rec = check(c, q, o.a ? o.now : null);
  report += `${c}  [${fl.notiz}]\n  ★ ${rec ? desc(rec) + "\n    → " + rec.why : "–"}\n`;
  if (fl.erwartet && rec && !Testfall.sig(rec).startsWith(fl.erwartet))
    failer(c)(`erwartet Empfehlung „${fl.erwartet}…“, bekommen „${Testfall.sig(rec)}“`);
}

out(`\nGesamt ${totalMs} ms`);
out("---EMPFEHLUNGEN---\n" + report + "---ENDE---");
out(errors.length ? `\nFEHLER (${errors.length}):\n` + errors.join("\n") : "\nKeine Fehler.");
if (errors.length) throw new Error(errors.length + " Fehler");
