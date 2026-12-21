// Eure persoenlichen Einstellungen. Alle Zeiten in Minuten.
const CONFIG = {
  // Haltestellen rund um zu Hause und Fussweg dorthin
  home: {
    label: "Zuhause",
    stops: [
      { name: "Moselstraße", walk: 5 },
      { name: "Schwarzwaldstraße", walk: 5 },
      { name: "Pühnstraße", walk: 10, note: "durch den Park" },
      { name: "Friedrich-Eckart-Straße", walk: 10 },
      { name: "Riedenburger Straße", walk: 12 },
      { name: "Böhmerwaldplatz", walk: 20 },
      { name: "Richard-Strauss-Straße", walk: 20 },
    ],
  },

  // Ziele: Haltestellen in der Naehe und Fussweg von dort
  destinations: [
    // Reihenfolge = Kacheln, je zwei nebeneinander: Zentrum, Tore, Kultur, Osten, Westen
    { id: "marien", label: "Marienplatz", stops: [{ name: "Marienplatz", walk: 0 }] },
    { id: "odeon", label: "Odeonsplatz", stops: [{ name: "Odeonsplatz", walk: 0 }] },
    { id: "sendling", label: "Sendlinger Tor", stops: [{ name: "Sendlinger Tor", walk: 0 }] },
    { id: "isartor", label: "Isartor", stops: [{ name: "Isartor", walk: 0 }] },
    { id: "oper", label: "Oper / Maximilianstr.", stops: [
      { name: "Nationaltheater", walk: 2 },
      { name: "Odeonsplatz", walk: 6 },
      { name: "Marienplatz", walk: 6 } ] },
    { id: "hdk", label: "Haus der Kunst", stops: [
      { name: "Nationalmuseum/Haus der Kunst", walk: 2 },
      { name: "Odeonsplatz", walk: 8 },
      { name: "Lehel", walk: 9 } ] },
    { id: "ost", label: "Ostbahnhof", stops: [
      { name: "Ostbahnhof", walk: 0 },
      { name: "Ostbahnhof Friedenstraße", walk: 3 } ] },
    // Werksviertel = Haltestelle Ostbahnhof Friedenstrasse; der Fussweg vom Ostbahnhof
    // (durch den Bahnhof) wird von der Suche automatisch ergaenzt
    { id: "werk", label: "Werksviertel", stops: [{ name: "Ostbahnhof Friedenstraße", walk: 0 }] },
    { id: "backstage", label: "Backstage", stops: [
      { name: "Hirschgarten", walk: 6 },
      { name: "Steubenplatz", walk: 12 } ] },
    { id: "sap", label: "SAP Garden", stops: [{ name: "Westfriedhof", walk: 15 }],
      // Rueckweg: Tram nach dem Spiel immer ueberfuellt -> U-Bahn bevorzugen
      returnAvoid: ["tram"] },
  ],

  // freie Suche und Standort
  search: {
    nearbyRadius: 400,   // Nachbarhaltestellen einer gesuchten Haltestelle (Meter Luftlinie)
    gpsRadius: 800,      // Haltestellen rund um den eigenen Standort
    poiRadius: 800,      // Haltestellen rund um einen gesuchten Ort (Restaurant, Adresse ...)
    // Ortssuche (braucht Internet): Photon von Komoot auf Basis von OpenStreetMap
    poiUrl: "https://photon.komoot.io/api/",
    poiBbox: "11.36,48.06,11.73,48.25",  // Stadtgebiet Muenchen
    poiCity: "München",
  },

  // Bewertung als Rangfolge, von oben nach unten (wie ein Sieb):
  // Jede Stufe behaelt nur die Verbindungen, die bei diesem Merkmal am besten sind
  // (bzw. innerhalb der Toleranz). Die naechste Stufe entscheidet nur noch zwischen diesen.
  // Reihenfolge aendern = Zeilen tauschen. Zeiten werden nie veraendert.
  ranking: [
    { rule: "zeitfenster", minutes: 15 },  // hoechstens 15 Min. spaeter am Ziel als die schnellste
    { rule: "meiden" },                    // ziel-spezifisch gemiedene Verkehrsmittel (returnAvoid/outAvoid)
    { rule: "abendsKeinBus" },             // spaetabends kein Bus, wenn es eine Alternative gibt
    { rule: "sbahnNurNotfalls" },          // S-Bahn/Regionalzug nur, wenn es nicht anders geht
    { rule: "keinLangerFussweg", limit: 15, tolerance: 3 }, // Gehzeit ueber 15 Min. (gesamt) ist ein Nachteil
    // weniger Umstiege gewinnt nur, wenn hoechstens 5 Min. spaeter am Ziel;
    // ist die Verbindung mit Umstieg mehr als 5 Min. schneller, lohnt sich der Umstieg
    { rule: "wenigerUmstiege", maxLater: 5 },
    { rule: "wenigerGehen", tolerance: 2 },// 2 Min. Unterschied gelten als gleich
    { rule: "bessereUmstiege" },           // ohne Laufweg, sicherer Anschluss, kurz im Freien warten
    { rule: "fruehesteAnkunft" },          // bei Gleichstand: spaeter losgehen
  ],

  rules: {
    changeTime: 3,          // Mindest-Umsteigezeit an derselben Haltestelle
    lateFrom: 21 * 60,      // ab wann "spaetabends" gilt ...
    lateUntil: 5 * 60,      // ... und bis wann (naechster Morgen)
    // Anschlusssicherheit: Unzuverlaessigkeit je Verkehrsmittel (U-Bahn am puenktlichsten).
    // Risiko eines Umstiegs = Wert vorher + Wert nachher (0..4); je hoeher, desto mehr Puffer noetig.
    unreliability: { ubahn: 0, tram: 1, bus: 2, sbahn: 2, zug: 2 },
    safeBuffer: [2, 3, 4, 5, 6],  // noetiger Puffer in Minuten fuer Risiko 0, 1, 2, 3, 4
    outdoorWaitTolerance: 3,// Wartezeit im Freien: so viele Minuten Unterschied gelten als gleich
    shortWalk: 12,          // Haltestellen bis zu dieser Gehzeit gelten als "nah" (fuer die Suche)
    maxTransfers: 4,
  },
};
