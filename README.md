# fixflip-ops

Steuert den Ankauf einer Wohnung zum Sanieren und Verkaufen: von „Weiterverfolgen“ (T1) bis zum Notar (T3). **Code führt durch den Ablauf, die KI liest und urteilt, du entscheidest an den Toren.** Der Gesamtplan steht im Repo `wg-deal-pipeline` unter `docs/agenten/`.

## Starten

Nötig ist nur [Node.js](https://nodejs.org) ab Version 22.18.

```bash
npm install
```

```bash
npm run demo
```

Die Vorführung mit erfundenen Zahlen läuft unter http://localhost:4101 und speichert nichts. Der echte Betrieb:

```bash
npm start
```

Danach http://localhost:4100 öffnen. Die Seite ist nur auf diesem Rechner erreichbar. Alles liegt im Ordner `daten/`: **diesen Ordner sichern** (vorher beenden) und nie einchecken.

## Mit KI

`.env.example` nach `.env` kopieren und `ANTHROPIC_API_KEY` eintragen. Ohne Schlüssel hakst du die KI-Schritte von Hand ab.

Vor dem ersten echten Dokument den Probelauf mit erfundenen Unterlagen starten. Er vergleicht das Ergebnis mit den bekannten Werten:

```bash
npm run ki:probe
```

- Ein Dokument geht erst an die KI, wenn du es **einzeln freigibst**. Darin können Namen und Schulden Dritter stehen. Ob du das darfst und ob der Vertrag zur Auftragsverarbeitung passt, kläre vor dem ersten echten Dokument.
- Jeder KI-Aufruf kostet Geld auf deinem API-Konto. Lege dort ein Monatslimit fest.

## Was gebaut ist

| Teil | Wo |
|---|---|
| Motor: Reihenfolge, Voraussetzungen, Tore, „veraltet, weil sich eine Zahl geändert hat“ | `src/kern/motor.ts` |
| Fahrplan Ankauf mit allen Schritten | `src/ankauf/fahrplan.ts` |
| Rechner, Marktwert, Ampel | `src/regeln/rechner.ts` |
| Alle Annahmen an einer Stelle | `src/regeln/annahmen.ts` |
| Alle Angaben, Pflichtlisten und Fragen an die Leser | `src/regeln/felder.ts` |
| Kontextpaket, drei Versuche, Protokoll jedes KI-Aufrufs | `src/ki/auftrag.ts` |
| Leser und Zweitleser, Zitat- und Risikoprüfung | `src/ki/leser.ts` |
| Council, Prüfer, Überwacher | `src/ki/council.ts`, `src/ki/pruefer.ts` |
| Übernahme aus der Pipeline | `src/pipeline.ts`, `POST /api/kandidat` |

**Noch nicht gebaut:** Umbau, Geld, Verkauf, Posteingang, Briefing, Notion, Slack und Kalender. Das System verschickt nichts selbst: Es legt Entwürfe ab, du schickst sie ab.

**Noch nicht erprobt:** Die KI-Teile sind mit Attrappen getestet, noch nie mit echten Unterlagen. Vor dem ersten Gebot mit alten Objekten vergleichen.

## Abweichungen vom Plan

- **Kein pg-boss und kein XState.** Der Ablauf ist eine Liste von Schritten mit Voraussetzungen. Entscheidend ist, dass eine geänderte Zahl alles danach ungültig macht. Das leisten hier rund 200 eigene Zeilen einfacher.
- **Fahrplan-Version:** Jedes Projekt merkt sich, mit welcher Fassung es angelegt wurde. Eine neue Fassung gilt aber sofort für alle laufenden Projekte, deren Schritte dann neu rechnen. Stabile alte Fassungen je Projekt kommen, sobald es mehrere Projekte gibt.
- **Schnelles Erstgebot** vor der vollen Prüfung, damit du nicht zu langsam bist. Es ist unverbindlich, bindend ist erst der Notarvertrag.
- **Postgres ohne Installation** (PGlite). Mit `DATABASE_URL` läuft alles auf einem echten Server.

## Prüfen

```bash
npm test
```

```bash
npm run typecheck
```
