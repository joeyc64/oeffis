#!/bin/bash
# Test der Verbindungssuche.
#   tests/run.sh               schnelle Pruefung (Plausibilitaet, Tempo, Empfehlungen)
#   tests/run.sh --voll        zusaetzlich Vollstaendigkeit gegen erschoepfende Einzelsuche (~20 s)
#   tests/run.sh --update      aktuelle Empfehlungen als neue Erwartung speichern
#   tests/run.sh --fall "..."  Testfall aus der App nachrechnen (eingefuegter Text mit OEF1:...)
# Die Empfehlungen werden mit tests/erwartet.txt verglichen; Abweichungen werden angezeigt.
# Nach einem Fahrplan-Update (montags) aendern sich Uhrzeiten: dann pruefen und mit --update uebernehmen.
# Bestaetigte Faelle aus der App stehen in tests/faelle.json und laufen mit, solange der Fahrplan sie abdeckt.
# Laeuft mit Node oder ohne Installation mit JavaScriptCore von macOS.
set -euo pipefail
cd "$(dirname "$0")/.."
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
printf '%s\n' "$@" > "$TMP/args"

JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc
if command -v node >/dev/null; then
  PRE='const fs=require("fs");var readText=(p)=>fs.readFileSync(p,"utf8");var out=(s)=>console.log(s);'
  RUN=node
elif [ -x "$JSC" ]; then
  PRE='var readText=(p)=>readFile(p);var out=(s)=>print(s);'
  RUN=$JSC
else
  echo "Weder node noch JavaScriptCore gefunden."; exit 1
fi
MAIN=tests/routing.test.js
[[ " $* " == *" --fall "* ]] && MAIN=tests/fall.js
{ echo "$PRE var ARGS=readText(\"$TMP/args\").split(\"\\n\").filter(Boolean);"
  cat app/config.js app/router.js tests/helpers.js "$MAIN"; } > "$TMP/t.js"

if [ "$MAIN" = tests/fall.js ]; then
  $RUN "$TMP/t.js" 2>&1 | grep -v '^global code@\|^Exception: Error: Datum'; exit 0
fi

status=0
$RUN "$TMP/t.js" > "$TMP/out.txt" 2>&1 || status=1
sed '/---EMPFEHLUNGEN---/,/---ENDE---/d' "$TMP/out.txt"
sed -n '/---EMPFEHLUNGEN---/,/---ENDE---/p' "$TMP/out.txt" | sed '1d;$d' > "$TMP/rec.txt"

if [[ " $* " == *" --update "* ]]; then
  cp "$TMP/rec.txt" tests/erwartet.txt; echo "Erwartung gespeichert: tests/erwartet.txt"
elif [ -f tests/erwartet.txt ]; then
  if diff -u tests/erwartet.txt "$TMP/rec.txt" > "$TMP/diff.txt"; then
    echo "Empfehlungen unveraendert."
  else
    echo; echo "EMPFEHLUNGEN GEAENDERT (- erwartet, + jetzt):"; tail -n +3 "$TMP/diff.txt"; status=1
  fi
fi
exit $status
