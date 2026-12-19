# Öffis ab Zuhause

Kleine Web-App für die Familie: die besten MVG-Verbindungen von zu Hause zu den üblichen
Zielen und zurück, nach unseren eigenen Regeln. Läuft im Browser und offline auf iPhone und iPad.

## Benutzen

1. Die App-Adresse in **Safari** öffnen.
2. Teilen-Knopf → **„Zum Home-Bildschirm“**.
3. Ab dann wie eine App starten. Der Fahrplan ist auf dem Gerät gespeichert und funktioniert
   auch ohne Netz. Nur die Ortssuche (Restaurants, Adressen) und Apple Karten brauchen Internet.

## Einstellungen ändern

Alles steht in **`app/config.js`** (mit Kommentaren):

- `home.stops`: Haltestellen rund um zu Hause mit Fußweg in Minuten
- `destinations`: die Ziel-Kacheln, je mit nahen Haltestellen und Fußweg
- `ranking`: die Rangfolge, nach der die Empfehlung ausgewählt wird (Zeilen tauschen = Priorität ändern)
- `rules`: Umsteigezeit, „spätabends“, Anschlusssicherheit je Verkehrsmittel
- `search`: Umkreise für Suche und Standort, Ortssuche

Nach dem Speichern auf GitHub wird die App automatisch neu veröffentlicht. Alle Geräte
bekommen die Änderung beim nächsten Öffnen mit Internet.

## Fahrplan

- Quelle: MVV Open Data (GTFS), Stadtgebiet München.
- Der Workflow **„Fahrplan aktualisieren“** lädt jeden Montag den aktuellen Fahrplan und
  veröffentlicht ihn. Manuell: GitHub → Actions → „Fahrplan aktualisieren“ → „Run workflow“.
- Lokal: `scripts/prepare.py` und `scripts/build_data.py` (Python 3, Rohdaten in `data/raw/gtfs`).

## Verbindungssuche testen

```
tests/run.sh            # Plausibilität, Tempo, Vergleich der Empfehlungen mit tests/erwartet.txt
tests/run.sh --voll     # zusätzlich: findet die Suche alles? (~20 s)
tests/run.sh --update   # geänderte Empfehlungen nach Prüfung als neue Erwartung speichern
```

Läuft ohne Installation (JavaScriptCore von macOS, sonst Node). Die Testtage liegen in der ersten
vollen Woche nach Fahrplanbeginn; nach einem Fahrplan-Update können sich Uhrzeiten verschieben.

## Daten und Dienste

- Fahrplan: Münchner Verkehrs- und Tarifverbund (MVV), Open Data
- U-/S-Bahn-Ausgänge: © OpenStreetMap-Mitwirkende (ODbL), siehe `scripts/exits.py`
- Ortssuche: Photon von Komoot (OpenStreetMap), nur bei Eingabe eines Ortes
- Ohne Echtzeitdaten: Verspätungen und kurzfristige Ausfälle sind nicht berücksichtigt.
