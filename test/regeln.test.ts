import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leseWert, wertFehler } from '../src/regeln/felder.ts';
import { ampelMarge, hoechstgebotEigenkapital, hoechstgebotMarge, marktwert, planB, rechne, type Eingabe } from '../src/regeln/rechner.ts';
import { erkenneArt } from '../src/kern/dokumente.ts';
import { hash } from '../src/kern/hash.ts';

// Beispiel 1 aus dem Leitfaden, Abschnitt 10.
const LF1: Eingabe = { verkaufspreis: 225_000, kaufpreis: 100_000, sanierung: 45_000, puffer: 0.15, marge: 0.18, grunderwerbsteuer: 0.065, notarGrundbuch: 0.018, makler: 0, grundschuld: 0, verkaufskosten: 0.0357, zins: 5000 / 75_000, beleihung: 1, monate: 9, halteProMonat: 350, fix: 0 };

test('Rechner trifft das Beispiel aus dem Leitfaden', () => {
  const r = rechne(LF1);
  assert.ok(Math.abs(r.gewinn - 48_767) <= 1, String(r.gewinn));
  assert.equal((r.marge * 100).toFixed(1), '21.7');
  assert.equal(r.sicherheitsabstand.toFixed(2), '0.94');
});
test('Höchstgebot: genau dort bleibt die Mindestmarge, 1.000 € mehr nicht', () => {
  const g = hoechstgebotMarge(LF1);
  assert.ok(rechne({ ...LF1, kaufpreis: g }).marge >= 0.18);
  assert.ok(rechne({ ...LF1, kaufpreis: g + 1000 }).marge < 0.18);
});
test('Höchstgebot nach Eigenkapital: das Geld reicht genau', () => {
  const e = { ...LF1, beleihung: 0.7 }, g = hoechstgebotEigenkapital(e, 100_000);
  assert.ok(rechne({ ...e, kaufpreis: g }).eigenkapital <= 100_000);
  assert.ok(rechne({ ...e, kaufpreis: g + 1000 }).eigenkapital > 100_000);
  assert.equal(hoechstgebotEigenkapital(e, 1000), 0);
});
test('Marktwert: nur beurkundete Preise, unteres Drittel, Makler als Gegenprobe', () => {
  const v = (x: number, b = true) => ({ eur_qm: x, beurkundet: b });
  assert.equal(marktwert([v(4000), v(4100), v(9000, false)]).ok, false);
  const m = marktwert([v(3900), v(4000), v(4200), v(9000, false)]);
  assert.ok(m.ok && m.eurQm === 4000);
  const t = marktwert([v(3900), v(4000), v(4200)], [{ eur_qm: 3500 }]);
  assert.ok(t.ok && t.zuHoch && t.eurQm === 3500);
});
test('Ampel hat eine gelbe Stufe zwischen Ziel und Alarm', () => {
  assert.deepEqual([0.18, 0.179, 0.12, 0.119].map((m) => ampelMarge(m, 0.18)), ['gruen', 'gelb', 'gelb', 'rot']);
});
test('Plan B vergleicht freie Miete mit der Rate', () => {
  assert.deepEqual(planB(120_000, 0.7, 6, 700, 100), { rate: 560, frei: 600, traegt: true });
});
test('Werte lesen: deutsche Zahlen, nichts raten', () => {
  assert.deepEqual(['1.250,50 €', '249.000 €', '75,5 m²', '3.5', '1.250', 'ca. 80', '', '12-14'].map((x) => leseWert('zahl', x)), [1250.5, 249000, 75.5, 3.5, 1250, null, null, null]);
  assert.equal(leseWert('datum', '1.3.2026'), '2026-03-01');
  assert.equal(leseWert('datum', '31.02.2026'), null);
  assert.equal(leseWert('ja', 'vielleicht'), null);
  assert.match(wertFehler('wohnflaeche', 7500)!, /außerhalb/);
  assert.match(wertFehler('__proto__', 1)!, /Unbekannt/);
});
test('Dokumentart nur bei eindeutigem Treffer', () => {
  assert.equal(erkenneArt('Protokoll ETV 2025.pdf', []), 'protokoll');
  assert.equal(erkenneArt('scan001.pdf', ['Teilungserklärung der Gemeinschaft']), 'teilungserklaerung');
  assert.equal(erkenneArt('scan001.pdf', ['Rechnung']), null);
});
test('Hash hängt nicht von der Reihenfolge der Schlüssel ab', () => assert.equal(hash({ a: 1, b: [2, { c: 3, d: 4 }] }), hash({ b: [2, { d: 4, c: 3 }], a: 1 })));
