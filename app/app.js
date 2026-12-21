// Oberflaeche: Ziel waehlen -> Empfehlung + weitere Moeglichkeiten
(async function () {
  const $ = (id) => document.getElementById(id);
  // Zeitwahl: day = Tage ab heute, time = Minuten (null = jetzt), arrive = "Ankunft bis"
  const state = { dir: "out", dest: null, day: 0, time: null, arrive: false };
  let router, planner, data;

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // ---- Zeitwahl ----
  const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  const roundUp = (m, step) => Math.ceil(m / step) * step;
  const isNow = () => state.time == null && state.day === 0 && !state.arrive;

  function nowParts() {
    const date = addDays(today0(), state.day);
    const t = state.time != null ? state.time : nowMin();
    return { date, t, isNow: isNow(), arrive: state.arrive };
  }

  // Uhrzeit setzen; ueber Mitternacht hinaus oder deutlich in der Vergangenheit -> naechster Tag
  function setTime(min) {
    while (min >= 1440) { min -= 1440; state.day++; }
    if (state.day === 0 && min < nowMin() - 60) state.day = 1;
    state.time = min;
  }

  // "heute"/"morgen" nur, wenn das stimmt; sonst neutral
  const dayWord = () => (state.day === 0 ? "heute" : state.day === 1 ? "morgen" : "an diesem Tag");

  function dayLabel(i) {
    if (i === 0) return "Heute";
    if (i === 1) return "Morgen";
    return addDays(today0(), i).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" });
  }

  function renderWhen() {
    $("when-now").classList.toggle("on", isNow());
    $("when-time-chip").classList.toggle("on", state.time != null);
    $("when-time-label").textContent = state.time != null ? fmt(state.time) : "Uhrzeit";
    const tv = state.time != null ? state.time : roundUp(nowMin(), 5) % 1440;
    $("when-time").value = fmt(tv);
    $("when-day-label").textContent = dayLabel(state.day);
    $("when-day-chip").classList.toggle("on", state.day !== 0);
    // Tage zur Auswahl: so weit der Fahrplan reicht, hoechstens 5 Wochen
    const sel = $("when-day");
    const maxDays = router ? Math.min(35, router.d.days - router.dayIndex(today0())) : 14;
    if (sel.options.length !== maxDays) {
      sel.innerHTML = Array.from({ length: Math.max(1, maxDays) }, (_, i) => `<option value="${i}">${dayLabel(i)}</option>`).join("");
    }
    sel.value = String(state.day);
    $("m-dep").classList.toggle("on", !state.arrive);
    $("m-arr").classList.toggle("on", state.arrive);
    renderReset();
  }

  // "↺ Zuruecksetzen" nur zeigen, wenn etwas von der Grundeinstellung abweicht
  // (Von Zuhause, Heute, Jetzt, Abfahrt ab, Startseite, leere Suche)
  function renderReset() {
    const isDefault = state.dir === "out" && isNow() && !state.other && !state.picking
      && $("view-result").hidden && !$("q").value;
    $("reset").hidden = isDefault;
  }

  function whenChanged() {
    renderWhen();
    if (state.dest && !$("view-result").hidden) show(state.dest);
  }

  // ---- persoenliche Favoriten (nur auf diesem Geraet) ----
  const FAV_KEY = "oeffis.favs";
  const favs = () => { try { return JSON.parse(localStorage.getItem(FAV_KEY)) || []; } catch { return []; } };
  const saveFavs = (f) => localStorage.setItem(FAV_KEY, JSON.stringify(f));
  const favKey = (x) => typeof x === "string" ? x : x && x.lat != null ? `poi:${x.lat},${x.lon}` : null;
  const destFavKey = (d) => d.stop || (d.poi ? favKey(d.poi) : null);
  const favDest = (f) => typeof f === "string" ? stopDest(f) : placeDest(f.lat, f.lon, f.name, { poi: f });

  // Ziel aus einer Haltestelle: die Haltestelle selbst + Nachbarhaltestellen im Umkreis
  function stopDest(name) {
    const s = router.stopInfo(name);
    const near = router.nearby(s.lat, s.lon, CONFIG.search.nearbyRadius).filter((x) => x.name !== name);
    return { id: "stop:" + name, label: name, stop: name,
             stops: [{ name, walk: 0 }, ...near.map((x) => ({ name: x.name, walk: x.walk }))] };
  }

  // Ort (eigener Standort oder gesuchter Ort): Haltestellen im Umkreis mit geschaetztem Fussweg
  function placeDest(lat, lon, label, extra = {}) {
    const radius = extra.poi ? CONFIG.search.poiRadius : CONFIG.search.gpsRadius;
    let near = router.nearby(lat, lon, radius);
    if (!near.length) near = router.nearby(lat, lon, 3000).slice(0, 3);
    near = near.slice(0, 12);
    return { id: extra.poi ? favKey(extra.poi) : "gps", label, lat, lon, place: true, ...extra,
             stops: near.map((x) => ({ name: x.name, walk: x.walk })) };
  }
  const gpsDest = (lat, lon) => placeDest(lat, lon, "Mein Standort", { gps: true });

  // ---- Start und Ziel ----
  // state.dest = gewaehlter Ort (Kachel/Suche); die andere Seite ist Zuhause oder state.other ("Start/Ziel aendern").
  // dir "out": andere Seite -> dest, "back": dest -> andere Seite.
  const HOME = { id: "home", label: CONFIG.home.label || "Zuhause", home: true, stops: CONFIG.home.stops };
  function ends() {
    const other = state.other || HOME;
    return state.dir === "out" ? { from: other, to: state.dest } : { from: state.dest, to: other };
  }
  // Auswahl auf der Startseite: normal neues Ziel; im Modus "andere Seite waehlen" die andere Seite
  function choose(d) {
    if (state.picking) {
      state.picking = false;
      state.other = d && d.home ? null : d;
      renderTiles();
      show(state.dest);
    } else {
      state.other = null;
      show(d);
    }
  }
  function startPicking() {
    state.picking = true;
    closeLinePop();
    renderTiles();
    $("view-result").hidden = true; $("view-pick").hidden = false; window.scrollTo(0, 0);
  }
  function cancelPicking() {
    state.picking = false;
    renderTiles();
    $("view-pick").hidden = true; $("view-result").hidden = false;
    renderReset();
  }

  function renderTiles() {
    const pk = state.picking;
    $("pick-hint").textContent = pk
      ? (state.dir === "out" ? `Start wählen für → ${state.dest.label}` : `Ziel wählen ab ${state.dest.label}`)
      : state.dir === "out" ? "Wohin geht's?" : "Von wo geht's los?";
    $("pick-cancel").hidden = !pk;
    const tiles = [];
    if (pk) tiles.push(`<button class="tile home" data-home="1">🏠 ${esc(HOME.label)}</button>`);
    if (pk || state.dir === "back")
      tiles.push(`<button class="tile gps" data-gps="1">📍 ${pk ? "Mein Standort" : "Von meinem Standort"}</button>`);
    for (const d of CONFIG.destinations) tiles.push(`<button class="tile" data-id="${d.id}">${esc(d.label)}</button>`);
    favs().forEach((f, i) => tiles.push(`<button class="tile fav" data-fav="${i}">${esc(typeof f === "string" ? f : (f.icon || "") + " " + f.name)}</button>`));
    $("tiles").innerHTML = tiles.join("");
    for (const b of $("tiles").querySelectorAll(".tile")) b.onclick = () => {
      if (!planner) return;
      if (b.dataset.home) choose(HOME);
      else if (b.dataset.gps) locate();
      else if (b.dataset.fav) choose(favDest(favs()[Number(b.dataset.fav)]));
      else choose(CONFIG.destinations.find((d) => d.id === b.dataset.id));
    };
    renderReset();
  }

  function locate() {
    if (!window.isSecureContext || !navigator.geolocation) {
      alert("Der Standort ist nur in der veröffentlichten Version (https) verfügbar.");
      return;
    }
    $("status").hidden = false; $("status").textContent = "Standort wird ermittelt …";
    navigator.geolocation.getCurrentPosition((pos) => {
      $("status").hidden = true;
    renderWhen();
      choose(gpsDest(pos.coords.latitude, pos.coords.longitude));
    }, (err) => {
      $("status").textContent = err.code === 1
        ? "Kein Zugriff auf den Standort. In den iPhone-Einstellungen unter Datenschutz → Ortungsdienste erlauben."
        : "Standort konnte nicht ermittelt werden.";
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  }

  // ---- Suche: Haltestellen sofort (offline), Orte ueber Photon (online) ----
  const POI_SKIP = new Set(["bus_stop", "tram_stop", "station", "halt", "subway_entrance", "platform", "stop_position"]);
  function poiIcon(k, v) {
    if (["restaurant", "fast_food", "food_court"].includes(v)) return "🍽";
    if (["cafe", "ice_cream"].includes(v)) return "☕";
    if (["bar", "pub", "biergarten", "nightclub"].includes(v)) return "🍺";
    if (["museum", "gallery", "attraction", "artwork", "viewpoint"].includes(v)) return "🏛";
    if (["theatre", "cinema", "arts_centre", "concert_hall", "events_venue", "stadium", "music_venue"].includes(v)) return "🎭";
    if (["park", "garden", "playground", "sports_centre", "swimming_pool"].includes(v)) return "🌳";
    if (["hospital", "clinic", "doctors", "pharmacy"].includes(v)) return "🏥";
    if (k === "shop") return "🛍";
    if (k === "highway") return "🛣";
    return "📍";
  }
  let poiTimer = null, poiCtl = null, poiHits = [];
  async function fetchPois(q) {
    if (poiCtl) poiCtl.abort();
    poiCtl = new AbortController();
    const S = CONFIG.search;
    const url = `${S.poiUrl}?q=${encodeURIComponent(q)}&lang=de&limit=15&bbox=${S.poiBbox}`;
    const res = await fetch(url, { signal: poiCtl.signal });
    const js = await res.json();
    const seen = new Set(), out = [];
    for (const f of js.features || []) {
      const p = f.properties || {};
      if (S.poiCity && p.city !== S.poiCity) continue;
      if (POI_SKIP.has(p.osm_value) || p.osm_key === "public_transport") continue;
      const addr = [p.street && `${p.street}${p.housenumber ? " " + p.housenumber : ""}`, p.district || p.locality].filter(Boolean).join(", ");
      const name = p.name || addr;
      const key = name + "|" + (p.street || "") + "|" + (p.housenumber || "");
      if (!name || seen.has(key)) continue;
      seen.add(key);
      const [lon, lat] = f.geometry.coordinates;
      out.push({ name, sub: p.name ? addr : (p.district || p.postcode || ""), lat: +lat.toFixed(6), lon: +lon.toFixed(6),
                 icon: poiIcon(p.osm_key, p.osm_value) });
      if (out.length >= 6) break;
    }
    return out;
  }

  // ---- zuletzt gesucht (nur auf diesem Geraet): Haltestellen-Namen bzw. Orte mit Koordinaten ----
  const RECENT_KEY = "oeffis.recent";
  const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; } };
  const saveRecent = (r) => localStorage.setItem(RECENT_KEY, JSON.stringify(r));
  function addRecent(x) {
    const k = favKey(x);
    saveRecent([x, ...recent().filter((r) => favKey(r) !== k)].slice(0, 6));
  }
  // die letzten drei, ohne gemerkte Favoriten (die sind schon Kacheln) und ohne verschwundene Haltestellen
  function shownRecent() {
    const fk = new Set(favs().map(favKey));
    return recent().filter((r) => !fk.has(favKey(r)) && (typeof r !== "string" || (router && router.stopInfo(r)))).slice(0, 3);
  }

  function pickPoi(f) {
    $("q").value = ""; $("q").blur(); renderSugg();
    addRecent(f);
    choose(placeDest(f.lat, f.lon, f.name, { poi: f }));
  }
  function pickStop(name) {
    $("q").value = ""; $("q").blur(); renderSugg();
    addRecent(name);
    choose(stopDest(name));
  }

  // Suchfeld leer und angetippt: "Zuletzt gesucht"
  let qFocus = false;
  function renderRecent() {
    const list = shownRecent();
    const show = qFocus && !$("q").value.trim() && router && list.length > 0;
    $("sugg").hidden = !show; $("pick-tiles").hidden = !!show;
    if (!show) return;
    $("sugg").innerHTML = `<li class="sec">Zuletzt gesucht</li>` + list.map((r, i) => `<li class="rec">` +
      (typeof r === "string"
        ? `<button data-rec="${i}">🚏 ${esc(r)}</button>`
        : `<button data-rec="${i}" class="poi"><span>${r.icon || "📍"} ${esc(r.name)}</span>${r.sub ? `<small>${esc(r.sub)}</small>` : ""}</button>`) +
      `<button class="rec-x" data-recx="${i}" aria-label="Aus „Zuletzt gesucht“ entfernen">✕</button></li>`).join("");
    for (const b of $("sugg").querySelectorAll("button[data-rec]")) b.onclick = () => {
      const r = list[Number(b.dataset.rec)];
      if (typeof r === "string") pickStop(r); else pickPoi(r);
    };
    for (const b of $("sugg").querySelectorAll("button[data-recx]")) b.onclick = () => {
      const k = favKey(list[Number(b.dataset.recx)]);
      saveRecent(recent().filter((r) => favKey(r) !== k));
      $("q").focus(); qFocus = true; renderRecent();
    };
  }

  function renderSugg() {
    const q = $("q").value;
    const active = q.trim().length > 0 && router;
    $("sugg").hidden = !active; $("pick-tiles").hidden = !!active;
    renderReset();
    clearTimeout(poiTimer);
    if (!active) { renderRecent(); return; }
    const hits = router.searchStops(q, 5);
    const stopsHtml = hits.length
      ? `<li class="sec">Haltestellen</li>` + hits.map((h) => `<li><button data-stop="${esc(h.name)}">🚏 ${esc(h.name)}</button></li>`).join("")
      : "";
    const draw = (poiHtml) => {
      $("sugg").innerHTML = stopsHtml + poiHtml;
      for (const b of $("sugg").querySelectorAll("button[data-stop]")) b.onclick = () => pickStop(b.dataset.stop);
      for (const b of $("sugg").querySelectorAll("button[data-poi]")) b.onclick = () => pickPoi(poiHits[Number(b.dataset.poi)]);
    };
    if (q.trim().length < 3) { draw(hits.length ? "" : `<li class="none">Weiter tippen …</li>`); return; }
    draw(`<li class="sec">Orte</li><li class="none">Suche …</li>`);
    poiTimer = setTimeout(async () => {
      try {
        poiHits = await fetchPois(q.trim());
        if ($("q").value !== q) return;
        draw(`<li class="sec">Orte</li>` + (poiHits.length
          ? poiHits.map((f, i) => `<li><button data-poi="${i}" class="poi"><span>${f.icon} ${esc(f.name)}</span>${f.sub ? `<small>${esc(f.sub)}</small>` : ""}</button></li>`).join("")
          : `<li class="none">Keinen Ort in München gefunden</li>`));
      } catch (e) {
        if (e.name === "AbortError" || $("q").value !== q) return;
        draw(`<li class="sec">Orte</li><li class="none">Ortssuche braucht Internet</li>`);
      }
    }, 350);
  }

  // Liniensymbole: Antippen zeigt den Fahrplan der Linie an dieser Haltestelle in Fahrtrichtung
  let legReg = [];
  function badge(r) {
    const cls = r.mode === "ubahn" ? `ubahn ${r.line}` : r.mode;
    legReg.push(r);
    return `<span class="ln ${esc(cls)}" data-leg="${legReg.length - 1}" role="button" tabindex="0" ` +
      `aria-label="Fahrplan ${esc(r.line)} ab ${esc(r.from)}">${esc(r.line)}</span>`;
  }

  function taktTxt(t) {
    if (!t) return "–";
    if (t.med == null) return t.n === 1 ? "1 Fahrt" : `${t.n} Fahrten`;
    return t.lo === t.hi ? `alle ${t.med}` : `alle ${t.lo}–${t.hi}`;  // Einheit steht unter der Tabelle
  }

  function closeLinePop() {
    const p = $("linepop");
    if (p) p.remove();
  }

  function openLinePop(el) {
    const l = legReg[Number(el.dataset.leg)];
    if (!l) return;
    const wasOpen = $("linepop") && $("linepop").dataset.leg === el.dataset.leg;
    closeLinePop();
    if (wasOpen) return;
    const s = router.lineSchedule(l);
    const D = s.days, f = router.followUps(state.when, l, 3);
    const row = (name, cells) => `<tr><th>${name}</th>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
    const tm = (x) => (x == null ? "–" : fmt(x));
    const rows = [
      row("erste", D.map((d) => tm(d.first))),
      ...D[0].bands.map((b, k) => row(b.name, D.map((d) => taktTxt(d.bands[k].t)))),
      row("letzte", D.map((d) => tm(d.last))),
    ];
    const pop = document.createElement("div");
    pop.id = "linepop"; pop.dataset.leg = el.dataset.leg; pop.setAttribute("role", "dialog");
    pop.innerHTML = `<div class="lp-head">${el.outerHTML.replace(/ data-leg="\d+"| role="button"| tabindex="0"/g, "")}
        <span>ab <b>${esc(s.from)}</b><br>Richtung ${esc(s.headsign)}</span>
        <button class="lp-x" aria-label="Schließen">✕</button></div>
      <table><thead><tr><th></th>${D.map((d) => `<th>${d.label}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>
      ${f.next.length ? `<p class="lp-next">Nach dieser: ${f.next.map(fmt).join(", ")}</p>` : `<p class="lp-next">Letzte Fahrt ${dayWord()}</p>`}
      <p class="lp-note">Takt in Minuten. Typischer Tag laut Fahrplan; Ferien und Feiertage können abweichen.</p>`;
    document.body.appendChild(pop);
    // unter dem Symbol, sonst darueber; immer im sichtbaren Bereich
    const r = el.getBoundingClientRect(), h = pop.offsetHeight, w = pop.offsetWidth, vw = window.innerWidth, vh = window.innerHeight;
    const top = r.bottom + 8 + h <= vh ? r.bottom + 8 : Math.max(8, r.top - 8 - h);
    pop.style.top = top + "px";
    pop.style.left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), vw - w - 8) + "px";
    pop.querySelector(".lp-x").onclick = closeLinePop;
  }

  function summaryLine(j) {
    const out = [];
    j.legs.forEach((l, i) => {
      if (l.type === "ride") out.push(badge(l));
      else if (l.min >= 8) out.push(`<span class="walkb">🚶 ${l.min} Min.</span>`);
    });
    return out.join('<span class="arrow">›</span>');
  }

  // Minuten bis zum Losgehen, gemessen an der echten Uhrzeit
  const fromNow = (j, ctx) => Math.round((ctx.date.getTime() + j.leave * 60000 - Date.now()) / 60000);
  function rel(j, ctx) {
    const d = fromNow(j, ctx);
    if (d > 240 || d < -30) return "";
    if (d < -1) return `<span class="rel past">verpasst</span>`;
    if (d <= 0) return `<span class="rel gone">jetzt los!</span>`;
    if (d >= 60) return `<span class="rel">in ${Math.floor(d / 60)} Std. ${d % 60} Min.</span>`;
    return `<span class="rel">in ${d} Min.</span>`;
  }

  // dezente Zeile: Takt + naechste Abfahrten derselben Linie (falls man sie verpasst)
  function takt(l) {
    const f = router.followUps(state.when, l);
    if (!f.next.length) return `<small class="takt">letzte Fahrt dieser Linie ${dayWord()}</small>`;
    const every = f.every ? `alle ${f.every} Min.` : "";
    return `<small class="takt">↻ ${[every, "danach " + f.next.map(fmt).join(", ")].filter(Boolean).join(" · ")}</small>`;
  }

  // Apple Karten: beschriftete Stecknadel genau am Bussteig/Gleis (Route ist dort ein Tipp)
  const KIND = { bus: "Bushaltestelle", tram: "Tramhaltestelle", ubahn: "U-Bahn", sbahn: "S-Bahn", zug: "Bahnsteig" };
  function pinLink(pt, title, pinLabel) {
    if (!pt) return "";
    const url = `https://maps.apple.com/?ll=${pt.lat},${pt.lon}&q=${encodeURIComponent(pinLabel)}&z=18`;
    return `<a class="maplink" href="${url}" target="_blank" rel="noopener">📍 ${esc(title)}</a>`;
  }
  const boardLink = (l) => pinLink(l.board, `Einstieg: ${KIND[l.mode] || "Haltestelle"} ${l.from}`,
    `${l.from} – ${l.line} Richtung ${l.headsign}`);
  const alightLink = (l) => pinLink(l.alight, `Ausstieg: ${l.to}`, `${l.to} – Ausstieg ${l.line}`);
  // Haltestelle, zu der man zu Fuss gegangen ist (kein Ausstieg dort)
  const stopPin = (name) => { const s = router.stopInfo(name); return s ? pinLink(s, `Haltestelle: ${name}`, name) : ""; };

  // Ausgang (U-/S-Bahn -> Bus/Tram) bzw. Zugang (Bus/Tram/Standort -> U-/S-Bahn)
  const UNDER = new Set(["ubahn", "sbahn"]);
  // Strassenname nur nennen, wenn er mehr sagt als der Stationsname
  const streetTxt = (street, station) => {
    const n = (x) => Router.norm(x || "");
    const a = n(street), b = n(station);
    return !a || a.includes(b) || b.includes(a) || a.split(" ")[0] === b.split(" ")[0] ? "" : ` ${esc(street)}`;
  };
  const roundM = (m) => (m < 30 ? "wenige" : "ca. " + Math.round(m / 10) * 10);
  function exitHint(j, idx) {
    const rides = j.legs.filter((x) => x.type === "ride");
    const l = j.legs[idx];
    if (!UNDER.has(l.mode)) return "";
    const ri = rides.indexOf(l);
    const prev = rides[ri - 1], next = rides[ri + 1];
    let out = "";
    // Zugang: vom vorherigen Ausstieg an der Oberflaeche oder vom eigenen Standort
    const E = ends(), a = E.from, d = E.to;
    let from = prev && !UNDER.has(prev.mode) ? { pt: prev.alight, what: `vom Ausstieg ${prev.line}` } : null;
    if (!prev && a && a.place)
      from = { pt: { lat: a.lat, lon: a.lon }, what: a.gps ? "vom Standort" : `von ${esc(a.label)}` };
    if (from) {
      const e = router.exitFor(l.board, from.pt);
      const st = e && streetTxt(e.street, l.from);
      if (e) out += `<small class="exit">⬇ ${st ? "Zugang" + st : "Passender Zugang"} · ${roundM(e.dist)} m ${from.what}</small>` +
        pinLink(e, "Zugang in Karten", `Zugang ${l.from}${e.street ? " – " + e.street : ""}`);
    }
    // Ausgang: zum naechsten Bus/Tram-Bussteig
    if (next && !UNDER.has(next.mode)) {
      const e = router.exitFor(l.alight, next.board);
      const st = e && streetTxt(e.street, l.to);
      if (e) out += `<small class="exit">⬆ ${st ? "Ausgang" + st : "Passender Ausgang"} · ${roundM(e.dist)} m zur ${KIND[next.mode] || "Haltestelle"} (${esc(next.line)})</small>` +
        pinLink(e, "Ausgang in Karten", `Ausgang ${l.to}${e.street ? " – " + e.street : ""}`);
    }
    // Ausgang zum gesuchten Ort (letzte Fahrt mit U-/S-Bahn)
    if (!next && d && d.place && !d.gps) {
      const e = router.exitFor(l.alight, { lat: d.lat, lon: d.lon });
      const st = e && streetTxt(e.street, l.to);
      if (e) out += `<small class="exit">⬆ ${st ? "Ausgang" + st : "Passender Ausgang"} · ${roundM(e.dist)} m bis ${esc(d.label)}</small>` +
        pinLink(e, "Ausgang in Karten", `Ausgang ${l.to}${e.street ? " – " + e.street : ""}`);
    }
    return out;
  }

  // Hinweis bei knappem Umstieg (zu wenig Puffer fuer die Kombination der Verkehrsmittel)
  const MODE_NAME = { bus: "Bus", tram: "Tram", ubahn: "U-Bahn", sbahn: "S-Bahn", zug: "Zug" };
  function tightHint(x, l) {
    if (!x || !x.risky) return "";
    const nxt = router.followUps(state.when, l).next[0];
    return `<small class="warn">⚠ Knapper Umstieg: ${x.wait} Min. nach ${MODE_NAME[x.fromMode] || "Fahrt"} (sicher wären ${x.need} Min.)` +
      (nxt != null ? ` – sonst ${fmt(nxt)}` : "") + `</small>`;
  }

  function steps(j) {
    const { from: A, to: B } = ends();
    const li = [];
    let clock = j.leave, lastRide = null, rideNo = 0;
    const lastRideIdx = j.legs.map((x) => x.type).lastIndexOf("ride");
    let walkedAfter = null;   // Haltestelle, zu der man nach der letzten Fahrt gelaufen ist
    for (const [idx, l] of j.legs.entries()) {
      if (l.type === "access") {
        const note = A.home && (CONFIG.home.stops.find((s) => s.name === l.to) || {}).note;
        const what = A.home || l.min ? `${l.min} Min. zu Fuß bis <b>${esc(l.to)}</b>` : `Ab <b>${esc(l.to)}</b>`;
        li.push([fmt(clock), what + (note ? `<small>${esc(note)}</small>` : "")]);
      } else if (l.type === "ride") {
        const gleis = l.board && l.board.label ? `, ${esc(l.board.label)}` : "";
        const seat = l.startsHere && l.mode !== "bus" ? ` · <span class="seat">startet hier – Sitzplatz</span>` : "";
        const x = rideNo > 0 && j.f ? j.f.xfers[rideNo - 1] : null;
        rideNo++;
        li.push([fmt(l.dep), `${badge(l)} Richtung ${esc(l.headsign)}<small>ab ${esc(l.from)}${gleis}${seat} · ${l.stops} Stat. bis <b class="alight">${esc(l.to)}</b>, an ${fmt(l.arr)}</small>${takt(l)}${tightHint(x, l)}${boardLink(l)}${exitHint(j, idx)}`]);
        clock = l.arr; lastRide = l;
      } else if (l.type === "walk") {
        if (idx > lastRideIdx) {
          // Fussweg nach der letzten Fahrt: kein Umstieg; Ausstiegs-Pin gehoert hierher (hier steigt man aus)
          li.push([fmt(clock), `${l.min} Min. zu Fuß zu <b>${esc(l.to)}</b>` + (!B.home && lastRide ? alightLink(lastRide) : "")]);
          walkedAfter = l.to;
        } else li.push([fmt(clock), `Umsteigen: ${l.min} Min. zu Fuß zu <b>${esc(l.to)}</b>`]);
        clock += l.min;
      } else if (l.type === "egress") {
        const note = B.home && (CONFIG.home.stops.find((s) => s.name === l.from) || {}).note;
        const goal = B.home ? "zu Hause" : "an " + esc(B.label);
        li.push([fmt(j.arrive), (l.min ? `${l.min} Min. zu Fuß – ${goal}` : goal) + (note ? `<small>${esc(note)}</small>` : "")
                                        + (B.home ? "" : walkedAfter ? stopPin(walkedAfter) : lastRide ? alightLink(lastRide) : "")
                                        + (B.poi ? pinLink(B, `Ziel: ${B.label}`, B.label) : "")]);
      }
    }
    return `<ol class="steps">${li.map(([t, d]) => `<li><span class="t">${t}</span><span class="d">${d}</span></li>`).join("")}</ol>`;
  }

  function card(j, ctx, best, idx) {
    const head = `<div class="head"><span class="leave">${fmt(j.leave)}</span>${rel(j, ctx)}</div>
      <div class="meta">an ${fmt(j.arrive)}${ctx.arrive && ctx.t - j.arrive > 0 ? ` <span class="buffer">(${ctx.t - j.arrive} Min. vorher)</span>` : ""} · ${j.arrive - j.leave} Min. · ${j.transfers ? j.transfers + "× umsteigen" : "ohne Umstieg"}</div>
      <div class="lines">${summaryLine(j)}</div>`;
    if (best) return `<div class="card best" data-i="${idx}"><div class="badge-rec">EMPFEHLUNG</div>${j.why ? `<div class="why">${esc(j.why)}</div>` : ""}${head}${steps(j)}</div>`;
    return `<details class="card" data-i="${idx}"><summary>${head}<div class="more-toggle">Details</div></summary>${steps(j)}</details>`;
  }

  function renderStar(dest) {
    const st = $("star");
    const key = destFavKey(dest);
    st.hidden = !key;
    if (!key) return;
    const on = favs().some((x) => favKey(x) === key);
    st.textContent = on ? "★ Gemerkt" : "☆ Merken";
    st.classList.toggle("on", on);
    st.onclick = () => {
      const f = favs();
      saveFavs(on ? f.filter((x) => favKey(x) !== key) : [...f, dest.stop || dest.poi]);
      renderStar(dest); renderTiles();
    };
  }

  function show(dest) {
    if (!planner || !dest) return;
    state.dest = dest;
    renderStar(dest);
    const E = ends();
    // Nachbarhaltestellen von Start und Ziel (ausser Zuhause und festen Zielen)
    // kurz: "Viktualienmarkt: auch Haltestellen bis 7 Min. zu Fuß", die Liste zum Aufklappen
    const nearTxt = (d) => {
      if (!(d.stop || d.place)) return "";
      const list = d.place ? d.stops : d.stops.filter((s) => s.name !== d.stop);
      if (!list.length) return "";
      const max = Math.max(...list.map((s) => s.walk));
      return `<details><summary>${esc(d.label)}: ${d.place ? "" : "auch "}Haltestellen bis ${max} Min. zu Fuß</summary>` +
        `<ul>${list.map((s) => `<li>${esc(s.name)} <span>${s.walk} Min.</span></li>`).join("")}</ul></details>`;
    };
    const near = [E.from, E.to].map(nearTxt).filter(Boolean);
    $("res-near").hidden = !near.length;
    $("res-near").innerHTML = near.join("");
    // "Von: Zuhause ✎" bzw. "Nach: Zuhause ✎" und Tauschen
    const other = state.dir === "out" ? E.from : E.to;
    $("res-ends").innerHTML = `${state.dir === "out" ? "Von" : "Nach"}: <button id="end-edit" class="end-edit">${esc(other.label)} ✎</button>` +
      `<button id="end-swap" class="end-swap" aria-label="Start und Ziel tauschen">⇅</button>`;
    // Tabs "Von Zuhause"/"Nach Hause" nur markieren, wenn die andere Seite wirklich Zuhause ist
    $("dir-out").classList.toggle("on", !state.other && state.dir === "out");
    $("dir-back").classList.toggle("on", !state.other && state.dir === "back");
    $("end-edit").onclick = startPicking;
    $("end-swap").onclick = () => { setDir(state.dir === "out" ? "back" : "out", true); };
    const ctx = nowParts();
    state.when = ctx.date;
    $("view-pick").hidden = true; $("view-result").hidden = false;
    renderReset();
    $("res-title").textContent = `${E.from.label} → ${E.to.label}`;
    const dayTxt = ctx.date.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
    $("res-sub").textContent = `${ctx.arrive ? "Ankunft bis " + fmt(ctx.t) : ctx.isNow ? "Jetzt" : "Abfahrt ab " + fmt(ctx.t)}, ${dayTxt}`;
    state.last = null; renderMoreBtns();
    if ([E.from, E.to].some((d) => d.place && !d.stops.length)) {
      $("res-best").innerHTML = `<div class="card">Keine Haltestelle in der Nähe gefunden.</div>`;
      $("res-more").innerHTML = ""; $("res-more-h").hidden = true; return;
    }
    if (!router.coversDate(ctx.date)) {
      $("res-best").innerHTML = `<div class="card">Für dieses Datum ist kein Fahrplan geladen.</div>`;
      $("res-more").innerHTML = ""; $("res-more-h").hidden = true; return;
    }
    // gemiedene Verkehrsmittel: Rueckweg-Regel des Starts (z.B. SAP Garden ohne Tram), Hinweg-Regel des Ziels
    const q = {
      date: ctx.date, t: ctx.t, from: E.from.stops, to: E.to.stops,
      avoid: [...new Set([...(E.from.returnAvoid || []), ...(E.to.outAvoid || [])])],
    };
    let opts, rec, more;
    if (ctx.arrive) {
      // nur Verbindungen, die man noch erreichen kann
      opts = planner.arriveBy(q).filter((j) => fromNow(j, ctx) >= -1);
      rec = planner.recommendArrive(opts);
      more = opts.filter((j) => j !== rec).slice(-PAGE);
    } else {
      opts = planner.options({ ...q, window: 60 });
      rec = planner.recommend(opts, ctx.t);
      more = opts.filter((j) => j !== rec).slice(0, PAGE);
    }
    if (!rec) {
      $("res-best").innerHTML = `<div class="card">${ctx.arrive
        ? `Bis ${fmt(ctx.t)} ist keine rechtzeitige Ankunft mehr möglich. Tipp: „Abfahrt ab“ wählen.`
        : "In der nächsten Stunde keine Verbindung gefunden."}</div>`;
      $("res-more").innerHTML = ""; $("res-more-h").hidden = true; return;
    }
    // noch nicht gezeigte Verbindungen fuer "Spaetere/Fruehere Verbindungen"
    const rest = opts.filter((j) => j !== rec && !more.includes(j));
    state.last = { ctx, q, dest, ends: E, rec, shown: [rec, ...more], now: Math.round((Date.now() - ctx.date.getTime()) / 60000),
                   rest, nextT: ctx.t + 60 };
    legReg = []; closeLinePop();
    $("res-best").innerHTML = card(rec, ctx, true, 0);
    $("res-more-h").hidden = !more.length;
    $("res-more").innerHTML = more.map((j, i) => card(j, ctx, false, i + 1)).join("");
    renderMoreBtns();
    window.scrollTo(0, 0);
  }

  // ---- Spaetere (bzw. bei "Ankunft bis" fruehere) Verbindungen nachladen ----
  const PAGE = 8;
  const MAX_LATER = 180;   // so weit (Min. nach der gewaehlten Zeit) wird hoechstens weitergesucht
  const canSearchOn = (L) => !L.ctx.arrive && L.nextT < L.ctx.t + MAX_LATER && L.nextT < 1440 + 240;
  function renderMoreBtns() {
    const L = state.last;
    $("more-later").hidden = !L || L.ctx.arrive || (!L.rest.length && !canSearchOn(L));
    $("more-earlier").hidden = !L || !L.ctx.arrive || !L.rest.length;
  }
  function addCards(list, atTop) {
    const L = state.last;
    const html = list.map((j) => { L.shown.push(j); return card(j, L.ctx, false, L.shown.length - 1); }).join("");
    $("res-more").insertAdjacentHTML(atTop ? "afterbegin" : "beforeend", html);
    $("res-more-h").hidden = false;
  }
  function showLater() {
    const L = state.last;
    if (!L) return;
    // weitersuchen, bis eine Seite voll ist oder die Grenze erreicht ist
    while (L.rest.length < PAGE && canSearchOn(L)) {
      const seen = new Set(L.shown.map((j) => j.key));
      const lastLeave = Math.max(...L.shown.map((j) => j.leave));
      const found = planner.options({ ...L.q, t: L.nextT, window: 60 })
        .filter((j) => !seen.has(j.key) && j.leave > lastLeave && !L.rest.some((r) => r.key === j.key));
      L.rest.push(...found);
      L.nextT += 60;
    }
    addCards(L.rest.splice(0, PAGE), false);
    renderMoreBtns();
    if (!L.rest.length && !canSearchOn(L) && $("more-later").hidden)
      $("res-more").insertAdjacentHTML("beforeend", `<p class="more-end">Keine weiteren Verbindungen in den nächsten ${MAX_LATER / 60} Stunden.</p>`);
  }
  function showEarlier() {
    const L = state.last;
    if (!L) return;
    addCards(L.rest.splice(-PAGE), true);   // als Block oben einfuegen, nach Abfahrt sortiert
    renderMoreBtns();
  }

  // ---- Versteckt: lange auf eine Verbindung druecken -> Testfall zum Weitergeben ----
  const WD = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
  function testfallText(j) {
    const L = state.last, c = L.ctx, d = L.dest, E = L.ends;
    const ymd = `${c.date.getFullYear()}-${String(c.date.getMonth() + 1).padStart(2, "0")}-${String(c.date.getDate()).padStart(2, "0")}`;
    const short = (x) => `${fmt(x.leave)}–${fmt(x.arrive)} ${x.rides.map((r) => r.line).join(" › ")}`;
    const code = Testfall.encode({
      d: ymd, t: c.t, a: c.arrive ? 1 : 0, now: L.now, dir: state.dir, start: E.from.label, ziel: E.to.label,
      from: L.q.from.map((s) => [s.name, s.walk]), to: L.q.to.map((s) => [s.name, s.walk]), av: L.q.avoid,
      fp: data.generated, rec: Testfall.sig(L.rec), mark: Testfall.sig(j),
    });
    const route = `${E.from.label} → ${E.to.label}`;
    return [
      "Öffis-Testfall",
      `${WD[c.date.getDay()]} ${c.date.getDate()}.${c.date.getMonth() + 1}. ${fmt(c.t)} ${c.arrive ? "Ankunft bis" : "Abfahrt ab"} · ${route}`,
      `Empfehlung: ${short(L.rec)}`,
      j === L.rec ? "Markiert: die Empfehlung" : `Markiert: ${short(j)}`,
      code,
      "Was sieht falsch aus?",
    ].join("\n");
  }

  function toast(msg) {
    let el = $("toast");
    if (!el) { el = document.createElement("div"); el.id = "toast"; document.body.appendChild(el); }
    el.textContent = msg; el.classList.add("on");
    clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), 2500);
  }

  async function shareTestfall(j) {
    const text = testfallText(j);
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
    } catch (e) { if (e.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(text); toast("Testfall kopiert"); }
    catch { prompt("Testfall kopieren:", text); }
  }

  let press = null, swallowClick = false;
  const res = $("view-result");
  res.addEventListener("pointerdown", (e) => {
    const c = e.target.closest(".card[data-i]");
    if (!c || e.target.closest("a") || !state.last) return;
    const j = state.last.shown[Number(c.dataset.i)];
    if (!j) return;
    press = { x: e.clientX, y: e.clientY, timer: setTimeout(() => {
      press = null; swallowClick = true;
      if (navigator.vibrate) navigator.vibrate(30);
      shareTestfall(j);
    }, 800) };
  });
  const cancel = () => { if (press) { clearTimeout(press.timer); press = null; } };
  res.addEventListener("pointermove", (e) => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) cancel(); });
  for (const ev of ["pointerup", "pointercancel", "scroll"]) res.addEventListener(ev, cancel, true);
  window.addEventListener("scroll", cancel, { passive: true });
  // der Klick nach dem langen Druecken soll keine Details auf-/zuklappen
  res.addEventListener("click", (e) => { if (swallowClick) { swallowClick = false; e.preventDefault(); e.stopPropagation(); } }, true);
  // Antippen eines Liniensymbols: Fahrplan-Fenster statt Karte auf-/zuklappen
  res.addEventListener("click", (e) => {
    const b = e.target.closest(".ln[data-leg]");
    if (!b || e.defaultPrevented) return;
    e.preventDefault(); e.stopPropagation();
    openLinePop(b);
  }, true);
  res.addEventListener("keydown", (e) => {
    const b = e.target.closest(".ln[data-leg]");
    if (b && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openLinePop(b); }
  });
  document.addEventListener("click", (e) => {
    if ($("linepop") && !e.target.closest("#linepop") && !e.target.closest(".ln[data-leg]")) closeLinePop();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeLinePop(); });
  window.addEventListener("scroll", closeLinePop, { passive: true });
  window.addEventListener("resize", closeLinePop);
  res.addEventListener("contextmenu", (e) => { if (e.target.closest(".card[data-i]") && !e.target.closest("a")) e.preventDefault(); });

  function setDir(dir, keepOther = false) {
    if (!keepOther) state.other = null;
    state.picking = false;
    state.dir = dir;
    $("dir-out").classList.toggle("on", dir === "out");
    $("dir-back").classList.toggle("on", dir === "back");
    $("dir-out").setAttribute("aria-selected", dir === "out");
    $("dir-back").setAttribute("aria-selected", dir === "back");
    renderTiles();
    if (state.dest && !$("view-result").hidden) show(state.dest);
  }


  $("more-later").onclick = showLater;
  $("more-earlier").onclick = showEarlier;
  $("dir-out").onclick = () => setDir("out");
  $("dir-back").onclick = () => setDir("back");
  $("pick-cancel").onclick = cancelPicking;
  $("back").onclick = $("back2").onclick = () => {
    closeLinePop();
    // zurueck zur Startseite: andere Seite wieder Zuhause, Tab passend markieren
    state.picking = false; state.other = null;
    $("dir-out").classList.toggle("on", state.dir === "out");
    $("dir-back").classList.toggle("on", state.dir === "back");
    $("view-result").hidden = true; $("view-pick").hidden = false; window.scrollTo(0, 0);
    renderTiles();
  };
  const resetNow = () => { state.day = 0; state.time = null; state.arrive = false; };
  // alles auf Grundeinstellung: Von Zuhause, Heute, Jetzt, Abfahrt ab, Startseite (Favoriten bleiben)
  $("reset").onclick = () => {
    closeLinePop();
    state.picking = false; state.other = null;
    resetNow();
    $("q").value = ""; $("q").blur(); renderSugg();
    $("view-result").hidden = true; $("view-pick").hidden = false;
    setDir("out");
    renderWhen();
    window.scrollTo(0, 0);
  };
  $("when-now").onclick = () => { resetNow(); whenChanged(); };
  $("when-30").onclick = () => { state.day = 0; setTime(nowMin() + 30); whenChanged(); };
  $("when-60").onclick = () => { state.day = 0; setTime(nowMin() + 60); whenChanged(); };
  $("when-time").onchange = (e) => {
    const [h, m] = (e.target.value || "").split(":").map(Number);
    if (Number.isNaN(h)) return;
    setTime(h * 60 + (m || 0)); whenChanged();
  };
  $("when-time").onclick = (e) => { try { e.target.showPicker(); } catch {} };
  $("when-day").onchange = (e) => {
    state.day = Number(e.target.value);
    if (state.time == null && state.day !== 0) state.time = roundUp(nowMin(), 15) % 1440;
    whenChanged();
  };
  $("m-dep").onclick = () => { state.arrive = false; whenChanged(); };
  $("m-arr").onclick = () => {
    state.arrive = true;
    if (state.time == null) setTime(roundUp(nowMin() + 60, 15));
    whenChanged();
  };
  // Nach laengerer Pause wieder auf "Jetzt"
  let hiddenAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > 15 * 60000) { resetNow(); whenChanged(); }
  });
  renderWhen();
  $("q").oninput = renderSugg;
  $("q").onfocus = () => { qFocus = true; renderSugg(); };
  // kurz warten: ein Tipp auf einen Vorschlag nimmt dem Feld den Fokus, bevor der Klick ankommt
  $("q").onblur = () => setTimeout(() => {
    if (document.activeElement === $("q")) return;
    qFocus = false; if (!$("q").value.trim()) renderSugg();
  }, 250);
  renderTiles();

  // ---- Version + Neu laden (ganz unten) ----
  const myVersion = typeof APP_VERSION !== "undefined" ? APP_VERSION : "?";
  async function reloadApp() {
    $("ver").textContent = "Lade neu …";
    try {
      // App-Dateien aus dem Offline-Speicher werfen (Fahrplan behalten), dann frisch laden
      for (const k of await caches.keys()) {
        const c = await caches.open(k);
        for (const r of await c.keys()) if (!r.url.includes("/data/")) await c.delete(r);
      }
      const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
      if (reg) await reg.update();
    } catch {}
    location.reload();
  }
  function renderVersion(newer) {
    $("ver").innerHTML = (newer ? `<button id="reload" class="reload new">Neue Version ${esc(newer)} – jetzt laden</button><br>` : "") +
      `Version ${esc(myVersion)} · <button id="reload2" class="reload">Neu laden</button>`;
    for (const id of ["reload", "reload2"]) if ($(id)) $(id).onclick = reloadApp;
  }
  // gibt es online eine neuere Version? (am Zwischenspeicher vorbei)
  async function checkVersion() {
    try {
      const txt = await (await fetch("version.js", { cache: "no-store" })).text();
      const m = /APP_VERSION\s*=\s*"([^"]*)"/.exec(txt);
      renderVersion(m && m[1] !== myVersion ? m[1] : null);
    } catch { /* offline */ }
  }
  renderVersion(null);
  checkVersion();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkVersion(); });

  // Offline-Speicher (nur ueber https bzw. localhost moeglich)
  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  try {
    data = await (await fetch("data/timetable.json")).json();
    router = new Router(data); planner = new Planner(router, CONFIG);
    const until = new Date(router.start.getTime() + (data.days - 1) * 86400000);
    $("status").hidden = true;
    renderWhen();
    $("foot").textContent = `Fahrplan MVV, Stand ${new Date(data.generated).toLocaleDateString("de-DE")}, gültig bis ${until.toLocaleDateString("de-DE")} · ohne Echtzeit` +
      (data.exits_source ? ` · Ausgänge ${data.exits_source}` : "");
  } catch (e) {
    $("status").textContent = "Fahrplan konnte nicht geladen werden: " + e.message;
  }
})();
