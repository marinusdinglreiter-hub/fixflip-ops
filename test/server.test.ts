import assert from 'node:assert/strict';
import { request } from 'node:http';
import { after, test } from 'node:test';
import { ANKAUF } from '../src/ankauf/fahrplan.ts';
import { Betrieb } from '../src/betrieb.ts';
import { oeffneDb } from '../src/kern/db.ts';
import { fakten } from '../src/kern/fakten.ts';
import { macheServer } from '../src/server.ts';
import { pdf, PROTOKOLL } from './hilfe.ts';

const db = await oeffneDb(), b = new Betrieb(db, ANKAUF, null);
const s = macheServer(b, { token: 'geheim' }).listen(0, '127.0.0.1');
await new Promise((r) => s.once('listening', r));
const port = (s.address() as { port: number }).port, host = `localhost:${port}`;
after(() => { s.close(); s.closeAllConnections(); return db.schliessen(); });
const ruf = (method: string, path: string, body: string | Uint8Array = '', headers: Record<string, string> = {}) =>
  new Promise<{ code: number; ort: string; text: string }>((ok, nein) => {
    const q = request({ port, host: '127.0.0.1', method, path, headers: { host, ...(method === 'POST' ? { origin: `http://${host}` } : {}), ...headers } }, async (r) => { let t = ''; for await (const c of r) t += c; ok({ code: r.statusCode!, ort: r.headers.location ?? '', text: t }); });
    q.on('error', nein).end(body);
  });
const form = (o: Record<string, string>) => new URLSearchParams(o).toString();

test('Anlegen, eintragen, ablegen, abhaken über die Seite', async () => {
  const r = await ruf('POST', '/neu', form({ kuerzel: 'lin12', titel: '<script>alert(1)</script>', stadt: 'Ingolstadt', kaufpreis: '150.000 €', wohnflaeche: '75', markt_schaetzung: '4000' }));
  assert.deepEqual([r.code, r.ort], [303, '/p/LIN12']);
  const seite = await ruf('GET', '/p/LIN12');
  assert.equal(seite.code, 200);
  assert.doesNotMatch(seite.text, /<script>alert/);
  assert.match(seite.text, /Unverbindlich bis/);
  assert.equal((await ruf('POST', '/p/LIN12/liste', form({ feld: 'vergleichspreise', eur_qm: '3.900', abschlag: '', quelle: 'GAA', beurkundet: 'ja' }))).code, 303);
  assert.deepEqual((await fakten(db, 1)).vergleichspreise!.wert, [{ eur_qm: 3900, abschlag: null, quelle: 'GAA', beurkundet: true }]);
  assert.match((await ruf('POST', '/p/LIN12/liste', form({ feld: 'angebote', gewerk: 'Bad' }))).text, /Bitte ausfüllen: Firma, Betrag/);
  assert.match((await ruf('POST', '/p/LIN12/fakt', form({ feld: 'wohnflaeche', wert: 'groß' }))).text, /kein gültiger Wert/);
  assert.equal((await ruf('POST', '/p/LIN12/gesendet', form({ id: '1' }))).code, 303);
  assert.equal((await ruf('POST', '/p/LIN12/ablage?name=Protokoll.pdf', await pdf(PROTOKOLL))).code, 204);
  assert.equal((await ruf('POST', '/p/LIN12/ablage?name=x.pdf', 'kein pdf')).code, 400);
  assert.match((await ruf('GET', '/p/LIN12/dokument/1')).text, /^%PDF/);
  assert.equal((await ruf('POST', '/p/LIN12/dokument', form({ id: '1', was: 'hand' }))).code, 303);
  assert.match((await ruf('GET', '/')).text, /LIN12/);
});

test('Fremde Seiten kommen nicht heran', async () => {
  assert.equal((await ruf('POST', '/neu', form({ kuerzel: 'BAD1', titel: 'x' }), { origin: 'http://boese.example' })).code, 403);
  assert.equal((await ruf('POST', '/neu', form({ kuerzel: 'BAD1', titel: 'x' }), { origin: '' })).code, 403);
  assert.equal((await ruf('GET', '/', '', { host: 'boese.example' })).code, 403);
  assert.equal((await ruf('POST', '/api/kandidat', '{}')).code, 401);
});

test('Kandidat aus der Pipeline wird einmal zum Projekt, Werte bleiben Annahmen', async () => {
  const k = JSON.stringify({ key: 'immoscout:1', listing: { title: '3 Zimmer', address: 'Münchener Str. 5, Ingolstadt' }, parsed: { city: 'Ingolstadt', purchasePrice: 180000, livingAreaSqm: 70, rooms: 3 }, screening: { exitEurPerSqmMarket: 3900 } });
  const a = await ruf('POST', '/api/kandidat', k, { authorization: 'Bearer geheim' });
  assert.equal(a.code, 201);
  assert.equal(JSON.parse(a.text).kuerzel, 'MÜN1');
  assert.equal(JSON.parse((await ruf('POST', '/api/kandidat', k, { authorization: 'Bearer geheim' })).text).kuerzel, 'MÜN1');
  assert.equal((await fakten(db, 2)).kaufpreis!.art, 'annahme');
  assert.equal((await ruf('GET', '/p/M%C3%9CN1')).code, 200);
});

test('Heartbeat läuft durch und wird vermerkt', async () => {
  await b.herzschlag();
  assert.equal((await db.query<{ fehler: string | null }>(`SELECT fehler FROM lauf`))[0]!.fehler, null);
});
