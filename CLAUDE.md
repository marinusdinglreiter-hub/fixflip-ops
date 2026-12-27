# fixflip-ops

Überblick: `README.md`.

## Regeln
- `daten/` enthält echte Projekte: nie leeren, überschreiben oder einchecken.
- Das System versendet nichts selbst. Kein Code, der Mails, Portalanfragen oder Zahlungen auslöst, ohne ausdrückliches Go.
- Kein Dokument geht ohne `ki_freigabe` an die KI.
- Rechnen, Vergleichen, Fristen und Reihenfolge macht Code, nie ein Sprachmodell.
- KI-Aufrufe nur über `fuehreAus` in `src/ki/auftrag.ts`: ein Auftrag, begrenztes Paket, Prüfung durch Code.
- Annahmen nur in `src/regeln/annahmen.ts`. Ändert sich ein Schritt inhaltlich, `version` im Fahrplan erhöhen, dann rechnen laufende Projekte neu.
- Jeder gefundene Fehler wird zuerst ein Test.

## Prüfen
`npm test` und `npm run typecheck`.
