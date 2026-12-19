// Testfall aus der App nachrechnen: tests/run.sh --fall "<eingefuegter Text mit OEF1:...>"
// Zeigt alle Verbindungen mit ihren Merkmalen und fuer jede Stufe der Rangfolge, was uebrig bleibt.

const o = Testfall.decode(ARGS.join("\n"));
const q = fallQuery(o);
out(`Testfall: ${q.label}`);
out(`Start: ${q.from.map((s) => `${s.name} (${s.walk}′)`).join(", ")}`);
out(`Ziel:  ${q.to.map((s) => `${s.name} (${s.walk}′)`).join(", ")}${q.avoid.length ? "   gemieden: " + q.avoid.join(", ") : ""}`);
if (o.fp !== data.generated) out(`Hinweis: App-Fahrplan ${o.fp}, hier ${data.generated} – Uhrzeiten koennen abweichen.`);
if (!router.coversDate(q.date)) { out("Der Fahrplan deckt dieses Datum nicht (mehr) ab."); throw new Error("Datum nicht im Fahrplan"); }

const trace = [];
const { opts, rec } = runQuery(q, o.a ? o.now : null, trace);
const sig = Testfall.sig;
const marked = opts.find((j) => sig(j) === o.mark);
out(rec && sig(rec) === o.rec ? "\nEmpfehlung wie in der App." : `\nABWEICHUNG: App empfahl ${o.rec}\n            jetzt: ${rec ? sig(rec) : "–"}`);
if (o.mark !== o.rec) out(marked ? "Markierte Verbindung gefunden (▶)." : `Markierte Verbindung NICHT mehr in der Liste: ${o.mark}`);

// Uebersicht: Nummer, Merkmale; ★ Empfehlung, ▶ markiert, · nicht im Auswahl-Pool
const pool = new Set(trace.pool || []);
const name = new Map(opts.map((j, i) => [j, "#" + (i + 1)]));
out("\n     los   an    Dauer Um Geh UmLauf Risiko Frei Bus>21 S Meid  Fahrten");
opts.forEach((j) => {
  const f = j.f, mk = (j === rec ? "★" : "") + (j === marked ? "▶" : "") + (pool.has(j) ? "" : "·");
  out(`${mk.padEnd(2)}${name.get(j).padStart(3)} ${fmt(j.leave)} ${fmt(j.arrive)} ${String(j.arrive - j.leave).padStart(4)}' ` +
      `${String(f.transfers).padStart(2)} ${String(f.walk).padStart(3)} ${String(f.xferWalk).padStart(6)} ${String(f.risky).padStart(6)} ` +
      `${String(f.outdoor).padStart(4)} ${String(f.busLate).padStart(5)} ${String(f.sbahn).padStart(2)} ${String(f.avoid).padStart(4)}  ${line(j)}`);
});
out("(· = nicht im Auswahl-Pool: Empfehlung nur aus Verbindungen mit Losgehen in den naechsten 20 Min.)");

out("\nRangfolge (Sieb):");
for (const st of trace) {
  const left = st.left || st.before;
  const gone = st.before.filter((j) => !left.includes(j));
  out(`  ${st.rule.padEnd(18)} ${st.before.length} → ${left.length}` +
      (gone.length ? `   raus: ${gone.map((j) => name.get(j)).join(" ")}` : "") +
      (marked && gone.includes(marked) ? "   ◀ markierte faellt hier raus" : ""));
}
out(`Ergebnis: ${rec ? name.get(rec) + " – " + rec.why : "keine Empfehlung"}`);

const errs = [];
for (const j of opts) sane((m) => errs.push(m), j, q.t, 60, q.arrive);
if (!q.arrive) complete((m) => errs.push(m), opts, q, q.t, 30);
out(errs.length ? `\nFEHLER:\n${errs.join("\n")}` : "\nSuche vollstaendig, alle Verbindungen stimmig.");
