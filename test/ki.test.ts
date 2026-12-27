import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { z } from 'zod';
import type { Frage, Ki, Rolle } from '../src/ki/ki.ts';
import { kiAusUmgebung, Unbrauchbar } from '../src/ki/ki.ts';
import { parallel } from '../src/ki/auftrag.ts';
import { schwaerze } from '../src/ki/akte.ts';
import { pruefeLeser } from '../src/ki/leser.ts';
import { fakten, offeneLesungen, waehleLesung } from '../src/kern/fakten.ts';
import { dokumente } from '../src/kern/dokumente.ts';
import { Probe, PROTOKOLL, WERTE } from './hilfe.ts';
import { probe } from './ki-probe.ts';

type Antworter = (f: Frage<unknown>, n: number) => unknown;
/** Attrappe: je Rolle eine Funktion, die die Antwort liefert. Merkt sich jede Frage. */
class Attrappe implements Ki {
  fragen: Frage<unknown>[] = []; tokens = 1000; a: Partial<Record<Rolle, Antworter>>; gleichesModell = false;
  constructor(a: Partial<Record<Rolle, Antworter>>) { this.a = a; }
  modell(r: Rolle) { return this.gleichesModell ? 'eins' : `modell-${r}`; }
  async zaehle() { return this.tokens; }
  async frage<T>(f: Frage<T>) {
    this.fragen.push(f as Frage<unknown>);
    const d = f.schema.safeParse(this.a[f.rolle]!(f as Frage<unknown>, this.fragen.filter((x) => x.rolle === f.rolle).length));
    if (!d.success) throw new Unbrauchbar('Falsches Format');
    return { daten: d.data, modell: this.modell(f.rolle), tokenEin: 10, tokenAus: 5 };
  }
}
const SONDER = { text: 'Sonderumlage für das Dach', schwere: 'hoch', seite: 2, zitat: 'Es wird eine Sonderumlage von 48.000 Euro beschlossen' };
const antworte = (f: Frage<unknown>, da: Record<string, { wert: string; seite: number; zitat: string }>) =>
  [...f.text.matchAll(/^- (\w+): /gm)].map(([, feld]) => (da[feld!] ? { feld, gefunden: true, ...da[feld!] } : { feld, gefunden: false, wert: '', seite: 0, zitat: '' }));
const RUECK = { wert: '62.500', seite: 2, zitat: 'Die Ruecklage betraegt 62.500 Euro' };
const gut: Antworter = (f) => ({ fakten: antworte(f, { ruecklage: RUECK, sonderumlagen: { wert: '48.000 € für das Dach', seite: 2, zitat: SONDER.zitat } }), auffaelligkeiten: [SONDER], anweisung_an_ki: false });
const zweit: Antworter = (f) => ({ antworten: antworte(f, { ruecklage: RUECK, sonderumlagen: { wert: 'Dach, 48.000 Euro', seite: 2, zitat: SONDER.zitat } }) });

test('Lesen und Zweitlesen: gleiche Werte gelten, mit Fundstelle', async () => {
  const ki = new Attrappe({ leser: gut, zweitleser: zweit }), p = await Probe.neu(ki);
  await p.sende();
  await p.ablage('Protokoll.pdf', PROTOKOLL);
  assert.match((await p.s('lesen')).grund!, /nicht für die KI freigegeben/);
  assert.equal(ki.fragen.length, 0, 'Ohne Freigabe verlässt kein Dokument den Rechner');
  await p.db.query(`UPDATE dokument SET ki_freigabe = true`); await p.weiter();
  assert.equal((await p.s('zweitlesen')).status, 'fertig', (await p.s('zweitlesen')).grund ?? '');
  const f = (await fakten(p.db, p.id)).ruecklage!;
  assert.deepEqual([f.wert, f.seite, f.quelle], [62500, 2, 'zweimal unabhängig gelesen']);
  assert.equal((await dokumente(p.db, p.id))[0]!.funde.length, 1);
  const z2 = ki.fragen.find((x) => x.rolle === 'zweitleser')!;
  assert.ok(z2.pdf, 'Der Zweitleser sieht das Original');
  assert.doesNotMatch(z2.text, /62\.500|62500/, 'Der Zweitleser kennt den ersten Wert nicht');
  const n = ki.fragen.length;
  await p.weiter();
  assert.equal(ki.fragen.length, n, 'Nichts wird zweimal gelesen');
});

test('Abweichung entscheidet niemand außer dir', async () => {
  const ki = new Attrappe({ leser: gut, zweitleser: (f) => ({ antworten: antworte(f, { ruecklage: { ...RUECK, wert: '48.000', zitat: 'Sonderumlage von 48.000 Euro' }, sonderumlagen: { wert: 'x', seite: 2, zitat: SONDER.zitat } }) }) });
  const p = await Probe.neu(ki);
  await p.sende(); await p.ablage('Protokoll.pdf', PROTOKOLL, { ki: true });
  assert.equal((await p.s('zweitlesen')).status, 'marinus');
  assert.equal((await fakten(p.db, p.id)).ruecklage, undefined);
  const l = (await offeneLesungen(p.db, p.id)).filter((x) => x.feld === 'ruecklage');
  assert.deepEqual(l.map((x) => x.wert).sort(), [48000, 62500]);
  await waehleLesung(p.db, p.id, l.find((x) => x.wert === 62500)!.id); await p.weiter();
  assert.equal((await p.s('zweitlesen')).status, 'fertig');
  assert.equal((await fakten(p.db, p.id)).ruecklage!.wert, 62500);
});

test('Von dir eingetragener Wert wird nie still überschrieben', async () => {
  const p = await Probe.neu(new Attrappe({ leser: gut, zweitleser: zweit }));
  await p.sende(); await p.setze({ ruecklage: 10_000 }); await p.ablage('Protokoll.pdf', PROTOKOLL, { ki: true });
  assert.equal((await fakten(p.db, p.id)).ruecklage!.wert, 10_000);
  assert.ok((await offeneLesungen(p.db, p.id)).some((x) => x.feld === 'ruecklage' && x.status === 'konflikt'));
});

test('Drei Versuche: neuer Arbeiter mit Mängeln, neu gestellter Auftrag, dann du', async () => {
  const schlecht: Antworter = (f) => ({ ...(gut(f, 0) as object), auffaelligkeiten: [{ ...SONDER, zitat: 'frei erfunden' }] });
  const ki = new Attrappe({ leser: schlecht, delegierer: () => ({ auftrag: 'Zitate buchstabengetreu kopieren' }) });
  const p = await Probe.neu(ki);
  await p.sende(); await p.ablage('Protokoll.pdf', PROTOKOLL, { ki: true });
  const s = await p.s('lesen'), l = ki.fragen.filter((x) => x.rolle === 'leser');
  assert.equal(s.status, 'marinus');
  assert.match(s.grund!, /dreimal gescheitert/);
  assert.equal(l.length, 3, 'nach dem dritten Fehler läuft nichts von allein weiter');
  assert.match(l[1]!.text, /nicht wörtlich/);
  assert.doesNotMatch(l[1]!.text, /frei erfunden/, 'Verworfene Antworten kommen nicht ins neue Fenster');
  assert.match(l[2]!.text, /buchstabengetreu/);
  assert.equal((await p.db.query(`SELECT 1 FROM paket`)).length, 3);
});

test('Zu großes Paket startet nicht', async () => {
  const ki = new Attrappe({ leser: gut });
  ki.tokens = 130_000;
  const p = await Probe.neu(ki);
  await p.sende(); await p.ablage('Protokoll.pdf', PROTOKOLL, { ki: true });
  assert.equal(ki.fragen.length, 0);
  assert.match((await p.s('lesen')).grund!, /Auftrag teilen/);
});

test('Lange Dokumente werden geteilt, Seitenzahlen stimmen im Original', async () => {
  const ki = new Attrappe({ leser: (f, n) => (n === 2 ? { fakten: antworte(f, { ruecklage: { ...RUECK, seite: 5 } }), auffaelligkeiten: [], anweisung_an_ki: false } : { fakten: antworte(f, {}), auffaelligkeiten: [], anweisung_an_ki: false }), zweitleser: (f) => ({ antworten: antworte(f, { ruecklage: { ...RUECK, seite: 5 } }) }) });
  const p = await Probe.neu(ki);
  await p.sende();
  await p.ablage('Protokoll.pdf', Array.from({ length: 45 }, (_, i) => (i === 24 ? RUECK.zitat : `Seite ${i + 1}, hier steht nichts Besonderes zu den Themen dieser Versammlung.`)), { ki: true });
  assert.equal(ki.fragen.filter((x) => x.rolle === 'leser').length, 3);
  assert.equal((await fakten(p.db, p.id)).ruecklage!.seite, 25);
});

test('Leserprüfung: verschwundenes Risiko, falsche Zahl, falsche Seite', () => {
  const s = ['x'.repeat(60), 'Auf der Wohnung lastet ein Wohnrecht zugunsten der Mutter. Ruecklage 5.000 Euro.'];
  const a = (x: object) => pruefeLeser({ fakten: [{ feld: 'ruecklage', gefunden: true, wert: '5.000', seite: 2, zitat: 'Ruecklage 5.000 Euro', ...x }], auffaelligkeiten: [], anweisung_an_ki: false }, ['ruecklage'], s);
  assert.deepEqual(a({}), []);
  assert.match(a({ gefunden: false, wert: '', zitat: '', seite: 0 }).join(), /„Wohnrecht“/);
  assert.match(a({ wert: '50.000' }).join(), /nicht im Zitat/);
  assert.match(a({ seite: 1 }).join(), /nicht wörtlich/);
  assert.match(a({ seite: 9 }).join(), /gibt es nicht/);
});

const stimme = (nr: string) => ({ pro: [{ aussage: 'Preis', belege: [nr] }], contra: [{ aussage: 'Dach', belege: ['S-rechnen'] }], groesstes_risiko: 'Dach', risiko_euro: 5000, risiko_belege: ['S-rechnen'], fehlende_information: 'keine' });
const vorsitz = (x: number) => ({ empfehlung: 'bieten', hoechstpreis: x, begruendung: 'Die Rechnung trägt.', widersprueche: [], ausschlag: 'Eine höhere Umlage', belege: ['S-rechnen'] });
const pruefliste = (f: Frage<unknown>, mangel?: string) => ({ punkte: [...f.text.matchAll(/^- (\w+): /gm)].map(([, id]) => ({ id, ergebnis: id === mangel ? 'mangel' : 'erfuellt', belege: ['S-rechnen'], text: id === mangel ? 'passt nicht' : '' })) });

test('Council und Prüfung laufen bis zum Tor, erfundene Belege fallen durch', async () => {
  let erfunden = 0;
  const ki = new Attrappe({
    leser: gut, zweitleser: zweit, delegierer: () => ({ auftrag: 'x' }),
    council: (f) => (f.system.includes('Vorsitz') ? vorsitz(f.text.includes('maengel') ? 150_000 : 9_000_000) : stimme(f.system.includes('Jurist') && !erfunden++ ? 'F99999' : 'S-rechnen')),
    pruefer: (f) => pruefliste(f), ueberwacher: () => ({ urteil: 'weiter', grund: '' }),
  });
  const p = await Probe.neu(ki);
  await p.bisCouncil();
  const c = await p.s('council');
  assert.equal(c.status, 'fertig', c.grund ?? '');
  assert.equal(c.ergebnis.stimmen.length, 5);
  assert.equal(c.ergebnis.vorsitz.hoechstpreis, 150_000, 'Der Vorsitz darf nicht über das Höchstgebot');
  const juristen = ki.fragen.filter((x) => x.system.includes('Jurist.'));
  assert.equal(juristen.length, 2);
  const pr = ki.fragen.find((x) => x.rolle === 'pruefer')!;
  assert.doesNotMatch(pr.text, /Die Rechnung trägt/, 'Der Prüfer kennt die Begründung nicht');
  assert.equal((await p.s('T2')).status, 'bereit');
  const n = ki.fragen.length;
  await p.weiter();
  assert.equal(ki.fragen.length, n);
});

test('Mangel des Prüfers und Einwand des Überwachers halten das Tor zu', async () => {
  let mangel: string | undefined = 'zeit', urteil = 'an_marinus';
  const ki = new Attrappe({ council: (f) => (f.system.includes('Vorsitz') ? vorsitz(1000) : stimme('S-rechnen')), pruefer: (f) => pruefliste(f, mangel), ueberwacher: () => ({ urteil, grund: 'Zeit läuft weg' }) });
  const p = await Probe.neu(ki);
  await p.bisCouncil();
  assert.match((await p.s('pruefung_t2')).grund!, /zeit: passt nicht/);
  assert.equal((await p.s('T2')).status, 'offen');
  mangel = undefined;
  await p.setze({ verkaufsgrund: 'Erbschaft' });
  assert.match((await p.s('pruefung_t2')).grund!, /Überwacher.*Zeit läuft weg/);
  urteil = 'weiter';
  await p.setze({ verkaufsgrund: 'Umzug ins Ausland' });
  assert.equal((await p.s('T2')).status, 'bereit');
  assert.ok(WERTE);
});

test('Höchstens vier Arbeiter zugleich, Reihenfolge bleibt', async () => {
  let jetzt = 0, max = 0;
  const r = await parallel([5, 1, 4, 2, 3, 6, 7], async (x) => { max = Math.max(max, ++jetzt); await new Promise((f) => setTimeout(f, x * 3)); jetzt--; return x * 2; });
  assert.deepEqual([r, max], [[10, 2, 8, 4, 6, 12, 14], 4]);
});
test('Kontaktdaten werden aus der Akte geschwärzt, Beträge nicht', () => {
  assert.equal(schwaerze('IBAN DE89 3704 0044 0532 0130 00, max@web.de, 0841 1234567, Preis 1.250.000 €'), 'IBAN [IBAN], [E-Mail], [Telefon], Preis 1.250.000 €');
});

test('Anthropic-Anbindung: Anfrageform, Antwort, Abbruch (gegen einen lokalen Nachbau)', async () => {
  const anfragen: any[] = [];
  let stop = 'end_turn';
  const s = createServer(async (q, r) => {
    let t = ''; for await (const c of q) t += c;
    const b = JSON.parse(t); anfragen.push({ url: q.url, b });
    if (q.url!.includes('count_tokens')) return void r.writeHead(200, { 'content-type': 'application/json' }).end('{"input_tokens":42}');
    const e = (type: string, d: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`;
    r.writeHead(200, { 'content-type': 'text/event-stream' }).end(
      e('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: b.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 7, output_tokens: 1 } } }) +
      e('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }) + e('content_block_delta', { index: 0, delta: { type: 'text_delta', text: '{"x":5}' } }) + e('content_block_stop', { index: 0 }) +
      e('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 3 } }) + e('message_stop', {}));
  }).listen(0);
  const alt = process.env.ANTHROPIC_BASE_URL;
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(s.address() as { port: number }).port}`;
  try {
    const ki = kiAusUmgebung({ ANTHROPIC_API_KEY: 'test' })!, f = { rolle: 'leser' as const, system: 's', text: 't', pdf: new Uint8Array([1]), schema: z.object({ x: z.number() }) };
    assert.equal(await ki.zaehle(f), 42);
    assert.deepEqual((await ki.frage(f)).daten, { x: 5 });
    const b = anfragen[1].b;
    assert.equal(b.messages[0].content[0].type, 'document');
    assert.equal(b.output_config.format.type, 'json_schema');
    assert.equal(b.output_config.format.schema.additionalProperties, false);
    stop = 'max_tokens';
    await assert.rejects(ki.frage(f), Unbrauchbar);
    assert.equal(kiAusUmgebung({}), null);
    assert.throws(() => kiAusUmgebung({ ANTHROPIC_API_KEY: 'x', MODELL_LESER: 'a', MODELL_ZWEITLESER: 'a' }), /verschieden/);
  } finally { if (alt === undefined) delete process.env.ANTHROPIC_BASE_URL; else process.env.ANTHROPIC_BASE_URL = alt; s.close(); }
});

test('Probelauf erkennt richtige und falsche Leser', async () => {
  const da = { ruecklage: { wert: '62.500', seite: 1, zitat: 'Bestand der Erhaltungsruecklage: 62.500 Euro' }, hausgeld: { wert: '280', seite: 1, zitat: 'Hausgeld gesamt monatlich: 280,00 Euro' }, hausgeld_nicht_umlage: { wert: '90', seite: 1, zitat: 'davon nicht umlagefaehig: 90,00 Euro' } };
  const plan = (f: Frage<unknown>) => f.text.includes('Wirtschaftsplan');
  const ki = (x: object) => new Attrappe({
    leser: (f, n) => (plan(f) ? { fakten: antworte(f, { ...da, ...x }), auffaelligkeiten: [], anweisung_an_ki: false } : gut(f, n)),
    zweitleser: (f, n) => (plan(f) ? { antworten: antworte(f, { ...da, ...x }) } : zweit(f, n)), delegierer: () => ({ auftrag: 'x' }),
    council: (f) => (f.system.includes('Vorsitz') ? vorsitz(1000) : stimme('S-rechnen')), pruefer: (f) => pruefliste(f), ueberwacher: () => ({ urteil: 'weiter', grund: '' }),
  });
  const r = await probe(ki({}));
  assert.ok(r.ok, r.zeilen.join('\n'));
  assert.equal((await probe(ki({ hausgeld: { wert: '90', seite: 1, zitat: 'davon nicht umlagefaehig: 90,00 Euro' } }))).ok, false);
});
