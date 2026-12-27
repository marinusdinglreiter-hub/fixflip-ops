import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ANKAUF } from '../src/ankauf/fahrplan.ts';
import { akzeptiereRisiko, entscheideTor, pruefeFahrplan, vonHand } from '../src/kern/motor.ts';
import { legeProjektAn, versand } from '../src/kern/projekt.ts';
import { fakten, setzeFakt } from '../src/kern/fakten.ts';
import { JETZT, Probe, PROTOKOLL, WERTE } from './hilfe.ts';

test('Ohne KI: von T1 bis zur Übergabe, Schritt für Schritt', async () => {
  const p = await Probe.neu();
  await p.bisCouncil();
  const r = (await p.s('rechnen')).ergebnis;
  assert.equal((await p.s('ko')).status, 'fertig', (await p.s('ko')).grund ?? '');
  assert.ok(r.hoechstgebot > 150_000, String(r.hoechstgebot));
  assert.equal(r.eingabe.monate, 11, 'Wartezeit auf den WEG-Beschluss zählt zur Haltedauer');
  assert.equal((await p.s('T2')).status, 'offen');
  await p.hand('council');
  await p.hand('pruefung_t2');
  assert.equal((await p.s('T2')).status, 'bereit');
  await assert.rejects(p.tor('T2'), /Höchstpreis eintragen/);
  await assert.rejects(p.tor('T2', { betrag: r.hoechstgebot + 1 }), /begründen/);
  await p.tor('T2', { betrag: 155_000 });
  assert.equal((await p.s('T2')).status, 'fertig');
  await p.hand('angebot');
  await p.ablage('Kaufvertrag Entwurf.pdf', ['Kaufvertrag Entwurf'], { hand: true });
  assert.equal((await p.s('T2')).status, 'fertig', 'Der Vertragsentwurf macht T2 nicht ungültig');
  await p.setze({ finanzierungszusage: true, vertrag_preis: 156_000, vertrag_faelligkeit: 'Vormerkung', vertrag_uebergabe: '1.3.', vertrag_umlagen: 'Verkäufer', vertrag_vollmacht: true, vertrag_fragen: true, versicherung: true });
  assert.match((await p.s('vertrag')).grund!, /freigegeben hast du 155.000/);
  await p.setze({ vertrag_preis: 152_000 });
  await p.hand('pruefung_t3');
  await p.tor('T3');
  const [x] = await p.db.query<{ status: string }>(`SELECT status FROM projekt`);
  assert.equal(x!.status, 'gekauft');
});

test('Kein Schritt und kein Tor lässt sich überspringen', async () => {
  const p = await Probe.neu();
  await assert.rejects(entscheideTor(p.db, ANKAUF, p.id, 'T3', { ja: true, gesehen: '' }), /nicht bereit/);
  await assert.rejects(entscheideTor(p.db, ANKAUF, p.id, 'rechnen', { ja: true, gesehen: '' }), /kein Tor/);
  await assert.rejects(vonHand(p.db, ANKAUF, p.id, 'rechnen', 'passt schon'), /nicht von Hand/);
  await assert.rejects(vonHand(p.db, ANKAUF, p.id, 'council', 'passt schon'), /nicht dran/);
});

test('Neue Zahl macht Rechnung, Council und Freigabe ungültig', async () => {
  const p = await Probe.neu();
  await p.bisCouncil(); await p.hand('council'); await p.hand('pruefung_t2'); await p.tor('T2', { betrag: 150_000 });
  const vorher = (await p.s('rechnen')).ergebnis.hoechstgebot;
  await p.setze({ sonderumlage_anteil: 9000 });
  assert.ok((await p.s('rechnen')).ergebnis.hoechstgebot < vorher);
  assert.equal((await p.s('council')).status, 'wartet', 'die alte Abwägung gilt nicht mehr');
  assert.equal((await p.s('T2')).status, 'offen');
  await p.hand('council'); await p.hand('pruefung_t2');
  const t = await p.s('T2');
  assert.equal(t.status, 'bereit');
  assert.match(t.grund!, /gilt nicht mehr/);
});

test('Freigabe nur für den Stand, den du gesehen hast', async () => {
  const p = await Probe.neu();
  await p.bisCouncil(); await p.hand('council'); await p.hand('pruefung_t2');
  await assert.rejects(entscheideTor(p.db, ANKAUF, p.id, 'T2', { ja: true, betrag: 1000, gesehen: 'alt' }), /geändert/);
});

test('Lücken: Annahmen zählen nicht, Anfrage entsteht, nach drei Runden anrufen', async () => {
  const p = await Probe.neu();
  await p.bisCouncil();
  await setzeFakt(p.db, p.id, { feld: 'hausgeld', wert: 200, art: 'annahme' });
  await p.weiter();
  assert.match((await p.s('luecken')).grund!, /Hausgeld im Monat/);
  const v = (await versand(p.db, p.id)).filter((x) => x.status === 'entwurf');
  assert.equal(v.length, 1);
  assert.match(v[0]!.text, /- Hausgeld im Monat/);
  assert.doesNotMatch(v[0]!.text, /€|Finanzierung/);
  await p.sende(); await p.sende();
  assert.match((await p.s('luecken')).grund!, /Bitte anrufen/);
  await assert.rejects(akzeptiereRisiko(p.db, p.id, 'feld:hausgeld', ' '), /begründen/);
  await akzeptiereRisiko(p.db, p.id, 'feld:hausgeld', 'Verwalter hat es am Telefon bestätigt');
  await p.weiter();
  assert.equal((await p.s('luecken')).status, 'fertig');
});

test('K.-o.: Plan B, zu hoher Preis und Verlust im schlechten Fall', async () => {
  const p = await Probe.neu();
  await p.bisCouncil();
  await p.setze({ miete_plan_b: 300 });
  assert.match((await p.s('ko')).grund!, /Plan B trägt nicht/);
  assert.equal((await p.s('council')).status, 'offen');
  await p.setze({ miete_plan_b: 950, kaufpreis: 290_000 });
  assert.match((await p.s('ko')).grund!, /unter dem Angebotspreis/);
});

test('Schnelles Erstgebot braucht nur drei Zahlen', async () => {
  const p = await Probe.neu();
  await p.setze({ wohnflaeche: 75, markt_schaetzung: 4000, kaufpreis: 150_000 });
  const s = await p.s('schnell');
  assert.equal(s.status, 'fertig');
  assert.ok(s.ergebnis.bis > 0 && s.ergebnis.bis < 200_000);
  assert.ok(s.ergebnis.annahmen.length > 3);
});

test('Asbest und WEG-Beschluss', async () => {
  const p = await Probe.neu();
  await p.setze({ massnahmen: [{ was: 'Fenster neu', art: 'fenster' }], sanierung: WERTE.sanierung, baujahr: 1978 });
  assert.match((await p.s('genehmigungen')).grund!, /WEG-Beschluss/);
  await p.setze({ weg_wartezeit: 6 });
  assert.deepEqual([(await p.s('genehmigungen')).ergebnis.asbest, (await p.s('genehmigungen')).ergebnis.beschluss], [true, true]);
});

test('Klone sind getrennt, Dubletten bleiben eine Datei, Absage beendet', async () => {
  const p = await Probe.neu();
  const q = await legeProjektAn(p.db, 1, { kuerzel: 'ROS3', titel: 'Rosenheim' });
  await p.setze({ kaufpreis: 1_000_000 });
  assert.deepEqual(await fakten(p.db, q.id), {});
  await assert.rejects(legeProjektAn(p.db, 1, { kuerzel: 'lin12', titel: 'x' }), /gibt es schon/);
  const a = await p.ablage('a.pdf', PROTOKOLL);
  const [d] = await p.db.query<{ inhalt: Uint8Array }>(`SELECT inhalt FROM dokument WHERE id = $1`, [a]);
  const { legeAb } = await import('../src/kern/dokumente.ts');
  assert.deepEqual(await legeAb(p.db, p.id, 'kopie.pdf', new Uint8Array(d!.inhalt)), { id: a, neu: false });
  await assert.rejects(legeAb(p.db, p.id, 'x.exe', new Uint8Array([1, 2, 3])), /nur PDF/);
  const v = await Probe.neu();
  await v.bisCouncil(); await v.hand('council'); await v.hand('pruefung_t2'); await v.tor('T2', { ja: false });
  assert.equal((await v.db.query<{ status: string }>(`SELECT status FROM projekt`))[0]!.status, 'abgesagt');
});

test('Fahrplan ohne Kreise und Rückwärtsverweise', () => {
  assert.throws(() => pruefeFahrplan({ name: 'x', version: 1, schritte: [{ id: 'a', titel: 'a', wer: 'Tor', wartetAuf: ['b'] }, { id: 'b', titel: 'b', wer: 'Tor', wartetAuf: [] }] }), /nicht davor/);
  assert.ok(JETZT);
});
