// Verbindungsrechner (RAPTOR) auf dem kompakten MVV-Fahrplan.
// Zeiten intern in Minuten seit Mitternacht des Abfragetags.

class Router {
  constructor(data) {
    this.d = data;
    this.start = new Date(data.start + "T00:00:00");
    this.byName = new Map();
    data.stations.forEach((s, i) => {
      if (!this.byName.has(s[0])) this.byName.set(s[0], []);
      this.byName.get(s[0]).push(i);
    });
    // Station -> [ [musterIndex, position], ... ]
    this.stPat = data.stations.map(() => []);
    data.patterns.forEach((p, pi) => p.s.forEach((st, pos) => this.stPat[st].push([pi, pos])));
    this.foot = data.stations.map(() => []);
    for (const [a, b, m] of data.foot) { this.foot[a].push([b, m]); this.foot[b].push([a, m]); }
    this.cache = new Map();
  }

  // ---- Haltestellensuche ----
  static norm(s) {
    return s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
      .replace(/[^a-z0-9]+/g, " ").trim();
  }

  stopList() {
    if (this._stops) return this._stops;
    const m = new Map();
    this.d.stations.forEach((st, i) => {
      if (!this.stPat[i].length || m.has(st[0])) return;
      m.set(st[0], { name: st[0], n: Router.norm(st[0]), lat: st[1], lon: st[2] });
    });
    return (this._stops = [...m.values()]);
  }

  searchStops(q, limit = 8) {
    const toks = Router.norm(q).split(" ").filter(Boolean);
    if (!toks.length) return [];
    const res = [];
    for (const s of this.stopList()) {
      if (!toks.every((t) => s.n.includes(t))) continue;
      const rank = s.n.startsWith(toks[0]) ? 0 : (" " + s.n).includes(" " + toks[0]) ? 1 : 2;
      res.push([rank, s.name.length, s]);
    }
    res.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return res.slice(0, limit).map((r) => r[2]);
  }

  stopInfo(name) { return this.stopList().find((s) => s.name === name); }

  // Haltestellen (mit Abfahrten) im Umkreis, je Name die naechste, mit geschaetztem Fussweg
  nearby(lat, lon, radius) {
    const best = new Map();
    const k = Math.cos((lat * Math.PI) / 180);
    this.d.stations.forEach((st, i) => {
      if (!this.stPat[i].length) return;
      const d = Math.hypot((st[2] - lon) * 111320 * k, (st[1] - lat) * 110540);
      if (d <= radius && (!best.has(st[0]) || d < best.get(st[0]))) best.set(st[0], d);
    });
    return [...best].map(([name, d]) => ({ name, dist: Math.round(d), walk: Math.max(1, Math.ceil((d * 1.3) / 75)) }))
      .sort((a, b) => a.dist - b.dist);
  }

  // Bussteig/Gleis: {lat, lon, label}; label nur bei U-/S-Bahn-Gleisen ("Gleis 2")
  platform(i) {
    const pl = i == null || !this.d.platforms ? null : this.d.platforms[i];
    if (!pl) return null;
    const m = /(Gleis|Bushalt)\s*\d+/.exec(pl[2] || "");
    return { lat: pl[0], lon: pl[1], label: m ? m[0] : "" };
  }

  // Ausgang/Zugang einer U-/S-Bahn-Station: Kandidaten im Umkreis des Bahnsteigs,
  // gewaehlt wird der, der dem Ziel an der Oberflaeche (z.B. Anschluss-Bussteig) am naechsten liegt
  exitFor(platform, target, radius = 250) {
    if (!platform || !target || !this.d.exits) return null;
    const k = Math.cos((platform.lat * Math.PI) / 180);
    const dist = (a, b) => Math.hypot((a.lon - b.lon) * 111320 * k, (a.lat - b.lat) * 110540);
    let best = null;
    for (const [lat, lon, street] of this.d.exits) {
      const e = { lat, lon, street };
      if (dist(e, platform) > radius) continue;
      const d = dist(e, target);
      if (!best || d < best.dist) best = { ...e, dist: Math.round(d) };
    }
    return best;
  }

  stationsNamed(name) {
    const r = this.byName.get(name);
    if (!r) throw new Error("Haltestelle nicht im Fahrplan: " + name);
    return r;
  }

  dayIndex(date) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    return Math.round((d - this.start) / 86400000);
  }

  coversDate(date) {
    const i = this.dayIndex(date);
    return i >= 1 && i < this.d.days;
  }

  // aktive Fahrten je Muster fuer einen Tag (inkl. Nachlaeufer vom Vortag)
  tripsFor(di) {
    if (this.cache.has(di)) return this.cache.get(di);
    const sv = this.d.services;
    const res = this.d.patterns.map((p) => {
      const out = [];
      for (const [t0, pi, si] of p.t) {
        if (di - 1 >= 0 && sv[si][di - 1] === "1" && t0 + p.p[pi][p.p[pi].length - 1] >= 1440)
          out.push([t0 - 1440, pi]);
      }
      for (const [t0, pi, si] of p.t) if (sv[si][di] === "1") out.push([t0, pi]);
      out.sort((a, b) => a[0] - b[0]);
      return out;
    });
    if (this.cache.size > 4) this.cache.clear();
    this.cache.set(di, res);
    return res;
  }

  // origins/targets: [{st, walk, name}], t: Minuten, allow(mode) -> bool
  search({ date, t, origins, targets, allow = () => true, maxRounds = 5, changeTime = 3 }) {
    const di = this.dayIndex(date);
    const trips = this.tripsFor(di);
    const P = this.d.patterns, N = this.d.stations.length;
    const best = new Float64Array(N).fill(Infinity);
    let prev = new Array(N).fill(null);
    for (const o of origins) {
      const arr = t + o.walk;
      if (arr < best[o.st]) {
        best[o.st] = arr;
        prev[o.st] = { kind: "access", st: o.st, arr, walk: o.walk, place: o.name };
      }
    }
    let marked = new Set(origins.map((o) => o.st));
    const targetBest = () => {
      let b = Infinity;
      for (const tg of targets) b = Math.min(b, best[tg.st] + tg.walk);
      return b;
    };
    const results = [];
    let lastArr = Infinity;
    for (let k = 1; k <= maxRounds && marked.size; k++) {
      const cur = prev.slice();
      const Q = new Map();
      for (const st of marked) for (const [pi, pos] of this.stPat[st]) {
        if (!allow(P[pi].m)) continue;
        const q = Q.get(pi);
        if (q === undefined || pos < q) Q.set(pi, pos);
      }
      const newMarked = new Set();
      const bound = () => targetBest();
      for (const [pi, startPos] of Q) {
        const p = P[pi], tr = trips[pi];
        if (!tr.length) continue;
        let trip = null, board = null;
        for (let pos = startPos; pos < p.s.length; pos++) {
          const st = p.s[pos];
          if (trip) {
            const arr = trip[0] + p.p[trip[1]][2 * pos];
            if (arr < best[st] && arr < bound()) {
              best[st] = arr;
              cur[st] = { kind: "ride", st, arr, pat: pi, trip, from: board.pos, to: pos, prev: board.label };
              newMarked.add(st);
            }
          }
          const lab = prev[st];
          if (lab && pos < p.s.length - 1) {
            const ready = lab.arr + (lab.kind === "ride" ? changeTime : 0);
            const curDep = trip ? trip[0] + p.p[trip[1]][2 * pos + 1] : Infinity;
            if (ready < curDep) {
              const cand = this.earliest(tr, p, pos, ready);
              if (cand && cand[0] + p.p[cand[1]][2 * pos + 1] < curDep) {
                trip = cand; board = { pos, label: lab };
              }
            }
          }
        }
      }
      // Fusswege nur direkt nach einer Fahrt (genau ein Fussweg, keine Fussweg-Ketten).
      // Die Fahrt-Eintraege vorher festhalten, weil cur[] beim Anhaengen ueberschrieben wird.
      const rideLabels = [...newMarked].map((st) => cur[st]).filter((l) => l.kind === "ride");
      for (const lab of rideLabels) {
        const st = lab.st;
        for (const [nb, m] of this.foot[st]) {
          const arr = lab.arr + m;
          if (arr < best[nb]) {
            best[nb] = arr;
            cur[nb] = { kind: "walk", st: nb, arr, walk: m, prev: lab };
            newMarked.add(nb);
          }
        }
      }
      prev = cur;
      marked = newMarked;
      // Ergebnis dieser Runde (k Fahrten)
      let bt = null, ba = Infinity;
      for (const tg of targets) {
        const lab = prev[tg.st];
        if (lab && lab.kind !== "access" && lab.arr + tg.walk < ba) { ba = lab.arr + tg.walk; bt = tg; }
      }
      if (bt && ba < lastArr) {
        lastArr = ba;
        results.push(this.build(prev[bt.st], bt));
      }
    }
    return results;
  }

  // ---- Mehrkriterien-Suche ueber ein Zeitfenster (McRAPTOR, rueckwaerts ueber die Losgeh-Zeiten) ----
  // Findet alle Verbindungen, die in keinem Merkmal schlechter sind als eine andere:
  // spaeter los, frueher an, weniger Fahrten, weniger Gehzeit und weniger "Minuspunkte" aus cost().
  // origins/targets: [{st, walk, name}], Losgehen zwischen t und t + window.
  // cost(mode, dep) -> Array fester Laenge (z.B. [S-Bahn, Bus spaetabends, gemieden]), wird pro Fahrt addiert.
  // risk(vonMode, nachMode) -> [Risikostufe, noetiger Puffer]: knappe Umstiege zaehlen als weiteres Merkmal;
  // bei einem knappen Anschluss wird zusaetzlich die naechste sichere Fahrt verfolgt.
  profile({ date, t, window = 60, origins, targets, cost = () => [], risk = null,
            maxRounds = 5, changeTime = 3 }) {
    const trips = this.tripsFor(this.dayIndex(date));
    const P = this.d.patterns, N = this.d.stations.length;
    // Label: {arr, walk, k (Fahrten), c (Minuspunkte), kind, st, prev, ...}
    // Ein Label a ist mindestens so gut wie b, wenn es in allem <= ist (frueher gefundene sind spaeter losgegangen).
    const le = (a, b) => {
      if (a.arr > b.arr || a.walk > b.walk || a.k > b.k) return false;
      for (let i = 0; i < a.c.length; i++) if (a.c[i] > b.c[i]) return false;
      return true;
    };
    const bags = new Array(N);
    const insert = (st, lab) => {
      const bag = bags[st] || (bags[st] = []);
      for (const x of bag) if (le(x, lab)) return false;
      let w = 0;
      for (const x of bag) { if (le(lab, x)) x.dead = true; else bag[w++] = x; }
      bag.length = w;
      bag.push(lab);
      return true;
    };
    // Ziele: kuerzester Weg je Station; gefundene Ankuenfte am Ziel begrenzen die Suche
    const tgt = new Map();
    for (const x of targets) if (!tgt.has(x.st) || x.walk < tgt.get(x.st).walk) tgt.set(x.st, x);
    const minEg = Math.min(...[...tgt.values()].map((x) => x.walk));
    const tbag = [];
    const prunedByTarget = (lab) => {
      const lb = { arr: lab.arr + minEg, walk: lab.walk + minEg, k: lab.k, c: lab.c };
      for (const x of tbag) if (le(x, lb)) return true;
      return false;
    };
    const results = [];
    const reachTarget = (lab) => {
      const tg = tgt.get(lab.st);
      if (!tg || lab.k === 0) return;
      const e = { arr: lab.arr + tg.walk, walk: lab.walk + tg.walk, k: lab.k, c: lab.c };
      for (const x of tbag) if (le(x, e)) return;
      let w = 0;
      for (const x of tbag) if (!le(e, x)) tbag[w++] = x;
      tbag.length = w;
      tbag.push(e);
      results.push(this.build(lab, tg));
    };
    const zero = [...cost("ubahn", 0).map(() => 0), 0];   // letzter Eintrag: Umstiegsrisiko
    const add = (c, d, r) => c.map((v, i) => v + (i < d.length ? d[i] : r));
    const lastMode = (l) => { while (l && l.kind !== "ride") l = l.prev; return l ? P[l.pat].m : null; };

    // alle moeglichen Losgeh-Zeiten im Fenster (Abfahrt an einer Starthaltestelle minus Fussweg)
    const leaves = new Set();
    for (const o of origins) for (const [pi, pos] of this.stPat[o.st]) {
      const p = P[pi];
      if (pos === p.s.length - 1) continue;
      for (const [t0, prof] of trips[pi]) {
        const L = t0 + p.p[prof][2 * pos + 1] - o.walk;
        if (L >= t && L <= t + window) leaves.add(L);
      }
    }
    const order = [...leaves].sort((a, b) => b - a);

    for (const L of order) {
      // Runde 0: Fussweg zu den Starthaltestellen
      let fresh = new Map();   // Station -> neue Labels der letzten Runde
      for (const o of origins) {
        const lab = { kind: "access", st: o.st, arr: L + o.walk, walk: o.walk, k: 0, c: zero, place: o.name };
        if (insert(o.st, lab)) fresh.set(o.st, [lab]);
      }
      for (let k = 1; k <= maxRounds && fresh.size; k++) {
        // Muster, die an markierten Stationen halten, ab der fruehesten Position
        const Q = new Map();
        for (const st of fresh.keys()) for (const [pi, pos] of this.stPat[st]) {
          const q = Q.get(pi);
          if (q === undefined || pos < q) Q.set(pi, pos);
        }
        const next = new Map();
        const mark = (lab) => { const l = next.get(lab.st); if (l) l.push(lab); else next.set(lab.st, [lab]); };
        for (const [pi, startPos] of Q) {
          const p = P[pi], tr = trips[pi];
          if (!tr.length) continue;
          let rb = [];   // Fahrten, in die man auf diesem Muster schon eingestiegen ist
          for (let pos = startPos; pos < p.s.length; pos++) {
            const st = p.s[pos];
            // aussteigen
            for (const r of rb) {
              const lab = { kind: "ride", st, arr: r.trip[0] + p.p[r.trip[1]][2 * pos], walk: r.walk, k, c: r.c,
                            pat: pi, trip: r.trip, from: r.pos, to: pos, prev: r.label };
              if (!prunedByTarget(lab) && insert(st, lab)) { mark(lab); reachTarget(lab); }
            }
            // einsteigen
            const here = fresh.get(st);
            if (!here || pos === p.s.length - 1) continue;
            for (const label of here) {
              if (label.dead) continue;
              const ready = label.arr + (label.kind === "ride" ? changeTime : 0);
              const trip = this.earliest(tr, p, pos, ready);
              if (!trip) continue;
              // an der Starthaltestelle nur Fahrten, mit denen man im Zeitfenster losgeht
              // (sonst verdraengt z.B. "auf die erste Tram am Morgen warten" andere Verbindungen)
              if (label.kind === "access" && trip[0] + p.p[trip[1]][2 * pos + 1] - label.walk > t + window) continue;
              const cands = [[trip, 0]];
              const pm = risk && label.kind !== "access" ? lastMode(label) : null;
              if (pm) {
                const [level, need] = risk(pm, p.m);
                const dep = trip[0] + p.p[trip[1]][2 * pos + 1];
                if (dep - label.arr < need) {
                  cands[0][1] = level;
                  const safe = this.earliest(tr, p, pos, label.arr + need);
                  if (safe) cands.push([safe, 0]);
                }
              }
              for (const [trip, rk] of cands) {
                const dep = trip[0] + p.p[trip[1]][2 * pos + 1];
                const r = { trip, dep, pos, label, walk: label.walk, c: add(label.c, cost(p.m, dep), rk) };
                const dom = (a, b) => a.walk <= b.walk && a.c.every((v, i) => v <= b.c[i]) &&
                  (a.trip === b.trip || (a.trip[1] === b.trip[1] && a.trip[0] <= b.trip[0]));
                if (rb.some((x) => dom(x, r))) continue;
                rb = rb.filter((x) => !dom(r, x));
                rb.push(r);
              }
            }
          }
        }
        // Fusswege direkt nach einer Fahrt (genau einer, keine Ketten)
        const rides = [];
        for (const l of next.values()) for (const x of l) if (!x.dead && x.kind === "ride") rides.push(x);
        for (const lab of rides) for (const [nb, m] of this.foot[lab.st]) {
          const w = { kind: "walk", st: nb, arr: lab.arr + m, walk: lab.walk + m, step: m, k, c: lab.c, prev: lab };
          if (!prunedByTarget(w) && insert(nb, w)) { mark(w); reachTarget(w); }
        }
        fresh = new Map();
        for (const [st, l] of next) { const a = l.filter((x) => !x.dead); if (a.length) fresh.set(st, a); }
      }
    }
    return results;
  }

  // Takt und naechste Abfahrten derselben Linie, die ebenfalls bis zur Ausstiegshaltestelle faehrt
  followUps(date, leg, n = 2) {
    const trips = this.tripsFor(this.dayIndex(date));
    const deps = new Set();
    this.d.patterns.forEach((p, pi) => {
      if (p.n !== leg.line) return;
      const i = p.s.indexOf(leg.fromSt);
      if (i < 0 || p.s.indexOf(leg.toSt, i + 1) < 0) return;
      for (const [t0, prof] of trips[pi]) deps.add(t0 + p.p[prof][2 * i + 1]);
    });
    const all = [...deps].sort((a, b) => a - b);
    const next = all.filter((d) => d > leg.dep).slice(0, n);
    const near = all.filter((d) => d >= leg.dep - 60 && d <= leg.dep + 90);
    const gaps = near.slice(1).map((d, i) => d - near[i]).sort((a, b) => a - b);
    const every = gaps.length ? gaps[gaps.length >> 1] : null;
    return { next, every };
  }

  // Fahrplan einer Linie an der Einstiegshaltestelle in Fahrtrichtung (bis zur Ausstiegshaltestelle):
  // fuer Mo-Fr, Sa, So/Feiertag je erste/letzte Abfahrt und ueblicher Takt in Zeitbloecken.
  // Typischer Tag = haeufigste Fahrtenzahl unter allen Tagen dieser Art im Fahrplan
  // (so verfaelschen Feiertage und Ferien nicht das Bild).
  lineSchedule(leg) {
    const P = this.d.patterns, sv = this.d.services;
    const pats = [];
    P.forEach((p) => {
      if (p.n !== leg.line) return;
      const i = p.s.indexOf(leg.fromSt);
      if (i < 0 || i === p.s.length - 1 || p.s.indexOf(leg.toSt, i + 1) < 0) return;
      pats.push([p, i]);
    });
    // Abfahrten eines Tages von 04:00 bis 04:00 am Folgetag (Fahrplan-Tage reichen ueber Mitternacht)
    const depsOn = (di) => {
      const s = new Set();
      for (const [p, i] of pats) for (const [t0, pr, si] of p.t) {
        const dep = t0 + p.p[pr][2 * i + 1];
        if (sv[si][di] === "1" && dep >= 240 && dep < 1680) s.add(dep);
        if (di + 1 < this.d.days && sv[si][di + 1] === "1" && dep < 240) s.add(dep + 1440);
        if (di > 0 && sv[si][di - 1] === "1" && dep >= 1680) s.add(dep - 1440);
      }
      return [...s].sort((a, b) => a - b);
    };
    const BANDS = [["bis 6", 240, 360], ["6–9", 360, 540], ["9–16", 540, 960], ["16–19", 960, 1140],
                   ["19–21", 1140, 1260], ["ab 21", 1260, Infinity]];
    const takt = (deps, a, b) => {
      const gaps = [];
      for (let k = 0; k < deps.length - 1; k++) if (deps[k] >= a && deps[k] < b) gaps.push(deps[k + 1] - deps[k]);
      const n = deps.filter((x) => x >= a && x < b).length;
      if (!n) return null;
      if (!gaps.length) return { n };
      gaps.sort((x, y) => x - y);
      // Minutenrundung im Fahrplan glaetten: 29 -> 30, 11 -> 10 (nur nahe an 5er-Schritten)
      const nice = (v) => { const r = Math.round(v / 5) * 5; return v >= 8 && Math.abs(v - r) <= 1 ? r : v; };
      const q = (f) => nice(gaps[Math.min(gaps.length - 1, Math.floor(f * gaps.length))]);
      return { n, lo: q(0.25), hi: q(0.75), med: q(0.5) };
    };
    const kinds = [["Mo–Fr", [2, 3, 4]], ["Sa", [6]], ["So/Feiertag", [0]]];
    const days = kinds.map(([label, wds]) => {
      const lists = [];
      for (let di = 1; di < this.d.days - 1; di++) {
        const d = new Date(this.start.getFullYear(), this.start.getMonth(), this.start.getDate() + di);
        if (wds.includes(d.getDay())) lists.push(depsOn(di));
      }
      const freq = new Map();
      for (const l of lists) freq.set(l.length, (freq.get(l.length) || 0) + 1);
      const mode = [...freq].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
      const deps = mode ? lists.find((l) => l.length === mode[0]) : [];
      return { label, first: deps[0], last: deps[deps.length - 1], n: deps.length,
               bands: BANDS.map(([name, a, b]) => ({ name, t: takt(deps, a, b) })) };
    });
    // Zeitbloecke, in denen an keinem Tag etwas faehrt, weglassen
    const keep = BANDS.map((_, k) => days.some((d) => d.bands[k].t));
    for (const d of days) d.bands = d.bands.filter((_, k) => keep[k]);
    return { line: leg.line, mode: leg.mode, from: leg.from, headsign: leg.headsign, days };
  }

  earliest(tr, p, pos, t) {
    // erste Fahrt mit Abfahrt an pos >= t
    let lo = 0, hi = tr.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (tr[mid][0] + 240 < t) lo = mid + 1; else hi = mid; }
    let bestTrip = null, bestDep = Infinity;
    for (let i = lo; i < tr.length; i++) {
      if (tr[i][0] > bestDep) break;
      const dep = tr[i][0] + p.p[tr[i][1]][2 * pos + 1];
      if (dep >= t && dep < bestDep) { bestDep = dep; bestTrip = tr[i]; }
    }
    return bestTrip;
  }

  build(label, target) {
    const S = this.d.stations, P = this.d.patterns;
    const legs = [];
    let l = label;
    while (l) {
      if (l.kind === "ride") {
        const p = P[l.pat];
        legs.push({
          type: "ride", line: p.n, mode: p.m, headsign: p.h,
          from: S[p.s[l.from]][0], to: S[p.s[l.to]][0],
          dep: l.trip[0] + p.p[l.trip[1]][2 * l.from + 1],
          arr: l.trip[0] + p.p[l.trip[1]][2 * l.to],
          stops: l.to - l.from, fromSt: p.s[l.from], toSt: p.s[l.to], startsHere: l.from === 0,
          board: this.platform(p.qd && p.qd[l.from]), alight: this.platform(p.qa && p.qa[l.to]),
        });
      } else if (l.kind === "walk") {
        legs.push({ type: "walk", to: S[l.st][0], from: S[l.prev.st][0], min: l.step ?? l.walk });
      } else {
        legs.push({ type: "access", place: l.place, to: S[l.st][0], min: l.walk });
      }
      l = l.prev;
    }
    legs.reverse();
    legs.push({ type: "egress", from: S[target.st][0], place: target.name, min: target.walk });
    const rides = legs.filter((x) => x.type === "ride");
    const access = legs[0];
    // Fussweg vor der ersten Fahrt ruckwaerts rechnen: so spaet wie moeglich losgehen
    let walkBefore = 0;
    for (const x of legs) { if (x.type === "ride") break; walkBefore += x.min; }
    const leave = rides[0].dep - walkBefore;
    // Ankunft: Ankunft an der letzten Haltestelle (inkl. Fusswegen nach der letzten Fahrt) + Weg zum Ziel
    const arrive = label.arr + target.walk;
    const walkTotal = legs.filter((x) => x.type !== "ride").reduce((a, x) => a + x.min, 0);
    return { legs, rides, leave, arrive, transfers: rides.length - 1, walkTotal,
             // eindeutig inkl. Ein-/Ausstieg und Ziel (gleiche Fahrt bis zu einer anderen Haltestelle ist eine andere Verbindung)
             key: legs.map((x) => x.type === "ride" ? `${x.line}@${x.dep}:${x.fromSt}>${x.toSt}` : `${x.type}:${x.to || x.place}`).join("|") };
  }
}

// Mehrere Suchen kombinieren und nach euren Regeln bewerten
class Planner {
  constructor(router, config) { this.r = router; this.c = config; }

  resolve(list, nameKey = "name") {
    const out = [];
    for (const s of list) for (const st of this.r.stationsNamed(s.name)) out.push({ st, walk: s.walk, name: s.name });
    return out;
  }

  // Start/Ziel um Nachbarhaltestellen in Gehweite ergaenzen (z.B. Ostbahnhof Friedenstrasse -> Ostbahnhof):
  // die Suche kennt Fusswege sonst nur nach einer Fahrt. Gehzeit ohne den Umsteigepuffer der Fusswege (2 Min.).
  withFoot(ends) {
    const best = new Map(ends.map((e) => [e.st, e]));
    for (const e of ends) for (const [nb, m] of this.r.foot[e.st]) {
      const walk = e.walk + Math.max(1, m - 2), cur = best.get(nb);
      if (!cur || walk < cur.walk) best.set(nb, { st: nb, walk, name: e.name });
    }
    return [...best.values()];
  }

  isLate(min) {
    const m = ((min % 1440) + 1440) % 1440;
    return m >= this.c.rules.lateFrom || m < this.c.rules.lateUntil;
  }

  // ---- Merkmale einer Verbindung (echte Werte, keine Zuschlaege) ----
  features(j, avoid = []) {
    const R = this.c.rules;
    const f = { avoid: 0, busLate: 0, sbahn: 0, transfers: j.transfers, walk: j.walkTotal,
                xferWalk: 0, risky: 0, outdoor: 0, xfers: [] };
    for (const r of j.rides) {
      if (avoid.includes(r.mode)) f.avoid++;
      if (r.mode === "bus" && this.isLate(r.dep)) f.busLate++;
      if (r.mode === "sbahn" || r.mode === "zug") f.sbahn++;
    }
    // Umstiege: Laufweg-Art, Puffer, Wartezeit im Freien
    let prev = null, walkBetween = 0;
    for (const l of j.legs) {
      if (l.type === "walk") walkBetween += l.min;
      if (l.type !== "ride") continue;
      if (prev) {
        const same = prev.alight && l.board && prev.alight.lat === l.board.lat && prev.alight.lon === l.board.lon;
        const kind = walkBetween > 0 ? 2 : same ? 0 : 1;   // 0 gleicher Steig, 1 gleiche Station, 2 Fussweg
        const wait = l.dep - prev.arr - walkBetween;
        const U = R.unreliability;
        const level = (U[prev.mode] ?? 2) + (U[l.mode] ?? 2);           // 0 (U->U) .. 4 (Bus->Bus)
        const need = R.safeBuffer[Math.min(level, R.safeBuffer.length - 1)];
        const risky = wait < need;
        const outdoor = l.mode === "bus" || l.mode === "tram" ? wait : 0;
        f.xferWalk += kind; f.risky += risky ? level : 0; f.outdoor += outdoor;
        f.xfers.push({ at: l.from, kind, wait, level, need, risky, outdoor, fromMode: prev.mode });
      }
      prev = l; walkBetween = 0;
    }
    return f;
  }

  // ---- Alle sinnvollen Verbindungen mit Losgehen ab t in einem Zeitfenster ----
  options({ date, t, from, to, window = 60, avoid = [] }) {
    const origins = this.withFoot(this.resolve(from)), targets = this.withFoot(this.resolve(to));
    const MODE = { tram: "Tram", bus: "Bus", ubahn: "U-Bahn", sbahn: "S-Bahn", zug: "Zug" };
    this._avoidName = avoid.map((m) => MODE[m] || m).join("/");
    // Eine Suche, die neben Ankunft und Umstiegen auch Gehzeit, S-Bahn, Bus spaetabends
    // und gemiedene Verkehrsmittel als eigene Merkmale fuehrt: so bleiben langsamere,
    // aber angenehmere Alternativen erhalten (statt Suchen mit ausgeschlossenen Verkehrsmitteln)
    const cost = (m, dep) => [avoid.includes(m) ? 1 : 0, m === "bus" && this.isLate(dep) ? 1 : 0,
                              m === "sbahn" || m === "zug" ? 1 : 0];
    const R = this.c.rules, U = R.unreliability;
    const risk = (a, b) => {
      const level = (U[a] ?? 2) + (U[b] ?? 2);
      return [level, R.safeBuffer[Math.min(level, R.safeBuffer.length - 1)]];
    };
    const res = this.r.profile({ date, t, window, origins, targets, cost, risk,
      maxRounds: this.c.rules.maxTransfers + 1, changeTime: this.c.rules.changeTime });
    const seen = new Map();
    for (const j of res) if (!seen.has(j.key)) { j.f = this.features(j, avoid); seen.set(j.key, j); }
    let all = [...seen.values()].filter((j) => j.leave >= t && j.leave <= t + window);
    // Verbindungen entfernen, die in allem gleich oder schlechter sind als eine andere
    const K = ["avoid", "busLate", "sbahn", "transfers", "walk", "xferWalk", "risky", "outdoor"];
    const noWorse = (b, a) => b.leave >= a.leave && b.arrive <= a.arrive && K.every((k) => b.f[k] <= a.f[k]);
    const better = (b, a) => b.leave > a.leave || b.arrive < a.arrive || K.some((k) => b.f[k] < a.f[k]);
    all = all.filter((a) => !all.some((b) => b !== a && noWorse(b, a) && better(b, a)));
    all.sort((a, b) => a.leave - b.leave || a.arrive - b.arrive);
    return all;
  }

  // "Ankunft bis": Verbindungen, die spaetestens zur Zeit t ankommen (Rueckschau 2 bzw. 4 Std.)
  arriveBy({ date, t, from, to, avoid = [] }) {
    for (const lb of [120, 240]) {
      const opts = this.options({ date, t: t - lb, from, to, window: lb, avoid }).filter((j) => j.arrive <= t);
      if (opts.length) return opts;
    }
    return [];
  }

  // ---- Sieb nach der Rangfolge aus CONFIG.ranking ----
  // arriveMode: Zeitfenster und Schluss-Stufe beziehen sich aufs Losgehen statt auf die Ankunft
  // trace (optional): Array, bekommt je Stufe {rule, left: verbliebene Verbindungen}
  rank(pool, arriveMode = false, trace = null) {
    const R = this.c.rules;
    let c = pool.slice();
    const keep = (val, tol = 0) => { const b = Math.min(...c.map(val)); c = c.filter((j) => val(j) <= b + tol); };
    for (const st of this.c.ranking) {
      if (trace && c.length > 1) trace.push({ rule: st.rule, before: c.slice() });
      switch (st.rule) {
        case "zeitfenster":
          if (arriveMode) { const l = Math.max(...c.map((j) => j.leave)); c = c.filter((j) => j.leave >= l - st.minutes); }
          else { const a = Math.min(...c.map((j) => j.arrive)); c = c.filter((j) => j.arrive <= a + st.minutes); }
          break;
        case "meiden": keep((j) => j.f.avoid); break;
        case "abendsKeinBus": keep((j) => j.f.busLate); break;
        case "sbahnNurNotfalls": keep((j) => j.f.sbahn); break;
        case "keinLangerFussweg": keep((j) => Math.max(0, j.f.walk - st.limit), st.tolerance || 0); break;
        case "wenigerUmstiege":
          if (st.maxLater == null) { keep((j) => j.f.transfers); break; }
          // Ein Umstieg mehr muss sich lohnen: eine Verbindung mit weniger Umstiegen verdraengt eine andere,
          // wenn sie hoechstens maxLater Min. spaeter ankommt (bei "Ankunft bis": frueher losgeht).
          // Zu lange Fusswege regelt die Stufe keinLangerFussweg.
          c = c.filter((j) => !c.some((k) => k.f.transfers < j.f.transfers
            && (arriveMode ? k.leave >= j.leave - st.maxLater : k.arrive <= j.arrive + st.maxLater)));
          break;
        case "wenigerGehen": keep((j) => j.f.walk, st.tolerance || 0); break;
        case "bessereUmstiege":
          keep((j) => j.f.xferWalk); keep((j) => j.f.risky); keep((j) => j.f.outdoor, R.outdoorWaitTolerance); break;
        case "fruehesteAnkunft":
          if (arriveMode) { keep((j) => -j.leave); keep((j) => j.arrive); }
          else { keep((j) => j.arrive); keep((j) => -j.leave); }
          break;
      }
      if (trace && trace.length && trace[trace.length - 1].rule === st.rule) trace[trace.length - 1].left = c.slice();
      if (c.length <= 1) break;
    }
    c.sort((a, b) => a.arrive - b.arrive || b.leave - a.leave);
    return c[0] || null;
  }

  // Empfehlung "Abfahrt ab": aus den Verbindungen, mit denen man in den naechsten 20 Min. losgeht
  recommend(opts, t, horizon = 20, trace = null) {
    const soon = opts.filter((j) => j.leave <= t + horizon);
    const pool = soon.length ? soon : opts.slice(0, 3);
    if (trace) trace.pool = pool;
    const rec = pool.length ? this.rank(pool, false, trace) : null;
    if (rec) rec.why = this.explain(rec, pool, false);
    return rec;
  }

  // Empfehlung "Ankunft bis"
  recommendArrive(opts, trace = null) {
    if (trace) trace.pool = opts;
    const rec = opts.length ? this.rank(opts, true, trace) : null;
    if (rec) rec.why = this.explain(rec, opts, true);
    return rec;
  }

  // Begruendung: Vergleich mit der schnellsten (bzw. bei "Ankunft bis" der spaetesten) Verbindung
  explain(rec, pool, arriveMode) {
    const ref = pool.slice().sort(arriveMode
      ? (a, b) => b.leave - a.leave || a.arrive - b.arrive
      : (a, b) => a.arrive - b.arrive || b.leave - a.leave)[0];
    if (!ref || ref === rec || (arriveMode ? ref.leave === rec.leave : ref.arrive === rec.arrive))
      return arriveMode ? "So spät wie möglich los" : "Schnellste Verbindung";
    const a = rec.f, b = ref.f, why = [];
    if (a.avoid < b.avoid) why.push("meidet " + (this._avoidName || "volle Linien"));
    if (a.busLate < b.busLate) why.push("abends ohne Bus");
    if (a.sbahn < b.sbahn) why.push("ohne S-Bahn");
    if (a.transfers < b.transfers) why.push(a.transfers === 0 ? "ohne Umstieg" : `${b.transfers - a.transfers}× weniger umsteigen`);
    if (a.walk < b.walk - 1) why.push(`${b.walk - a.walk} Min. weniger zu Fuß`);
    if (a.transfers === b.transfers) {   // Umstiegs-Qualitaet nur bei gleich vielen Umstiegen vergleichen
      if (a.xferWalk < b.xferWalk) why.push("Umstieg ohne Laufweg");
      if (a.risky < b.risky) why.push("sicherer Anschluss");
      if (a.outdoor < b.outdoor - 1) why.push(`${b.outdoor - a.outdoor} Min. weniger im Freien warten`);
    }
    const diff = arriveMode ? `${ref.leave - rec.leave} Min. früher los` : `${rec.arrive - ref.arrive} Min. später als die schnellste`;
    return (why.length ? why.join(", ") : "angenehmer") + " · " + diff;
  }
}

// ---- Testfall (verstecktes langes Druecken auf eine Verbindung): alles zum exakten Nachrechnen ----
const Testfall = {
  encode(o) { return "OEF1:" + btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); },
  decode(code) {
    const m = /OEF1:([A-Za-z0-9_-]+)/.exec(code);
    if (!m) throw new Error("Kein Testfall-Code (OEF1:...) gefunden");
    const b = m[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(decodeURIComponent(escape(atob(b + "===".slice((b.length + 3) % 4)))));
  },
  // kurze, vergleichbare Beschreibung einer Verbindung
  sig(j) { return j.legs.filter((l) => l.type === "ride").map((l) => `${l.line}@${fmt(l.dep)} ${l.from}>${l.to}`).join(" | "); },
};

function fmt(min) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
}

if (typeof module !== "undefined") module.exports = { Router, Planner, Testfall, fmt };
