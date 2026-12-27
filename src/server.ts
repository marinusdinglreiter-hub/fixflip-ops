/** Start: Oberfläche auf http://localhost:4100, Heartbeat alle 15 Minuten. Nur von diesem Rechner aus erreichbar. */
import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { ANKAUF } from './ankauf/fahrplan.ts';
import { Betrieb } from './betrieb.ts';
import { oeffneDb } from './kern/db.ts';
import { dokument, dokumente, legeAb } from './kern/dokumente.ts';
import { behalteWert, fakten, setzeFakt, waehleLesung } from './kern/fakten.ts';
import { akzeptiereRisiko, entscheideTor, neuVersuchen, vonHand, type Projekt } from './kern/motor.ts';
import { alsGesendet, legeProjektAn } from './kern/projekt.ts';
import { DOKUMENTARTEN, feld, leseWert, type FeldName } from './regeln/felder.ts';
import { kiAusUmgebung } from './ki/ki.ts';
import { ausPipeline } from './pipeline.ts';
import { h, projektseite, seite, startseite } from './web/seiten.ts';

class Hinweis extends Error { code: number; constructor(code: number, t: string) { super(t); this.code = code; } }
async function koerper(r: IncomingMessage, max: number): Promise<Buffer> {
  const teile: Buffer[] = [];
  let n = 0;
  for await (const t of r) { n += (t as Buffer).length; if (n > max) throw new Hinweis(413, 'Datei zu groß'); teile.push(t as Buffer); }
  return Buffer.concat(teile);
}
const zahlOderNichts = (s: string | null) => { const n = leseWert('zahl', s?.trim() || null); if (s?.trim() && n === null) throw new Error(`„${s}“ ist keine Zahl`); return (n as number | null) ?? undefined; };

export function macheServer(b: Betrieb, o: { token?: string } = {}): Server {
  const { db, plan } = b;
  /** Im Hintergrund weiterarbeiten. Ohne KI dauert das Millisekunden, mit KI Minuten. */
  const wecke = (id: number) => Promise.race([b.wecke(id).catch((e) => console.error(`Projekt ${id}:`, e)), new Promise((r) => setTimeout(r, 1500))]);
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const html = (t: string, code = 200) => res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin' }).end(t);
    let zurueck = '/';
    try {
      // Andere Webseiten im Browser dürfen hier nichts lesen oder auslösen (DNS-Rebinding, fremde Formulare).
      const host = (req.headers.host ?? '').replace(/:\d+$/, '');
      if (!['localhost', '127.0.0.1', 'host.docker.internal'].includes(host)) throw new Hinweis(403, 'Nur über localhost erreichbar');
      const teile = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);

      if (req.method === 'POST' && url.pathname === '/api/kandidat') {
        const soll = Buffer.from(`Bearer ${o.token ?? ''}`), ist = Buffer.from(req.headers.authorization ?? '');
        if (!o.token || soll.length !== ist.length || !timingSafeEqual(soll, ist)) throw new Hinweis(401, 'Token fehlt oder ist falsch');
        const p = await ausPipeline(db, plan.version, JSON.parse((await koerper(req, 2e6)).toString()));
        await wecke(p.id);
        res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ kuerzel: p.kuerzel }));
        return;
      }
      if (req.method === 'GET' && !teile.length) return void html(await startseite(db, plan, !!b.ki));
      if (req.method === 'POST') {
        const herkunft = req.headers.origin;
        if (!herkunft || new URL(herkunft).host !== req.headers.host) throw new Hinweis(403, 'Anfrage kam nicht von dieser Seite');
      } else if (req.method !== 'GET') throw new Hinweis(405, 'Nicht erlaubt');

      if (req.method === 'POST' && url.pathname === '/neu') {
        const f = new URLSearchParams((await koerper(req, 1e5)).toString());
        const werte = Object.fromEntries((['stadt', 'kaufpreis', 'wohnflaeche', 'markt_schaetzung'] as FeldName[]).map((n) => [n, f.get(n)]));
        const p = await legeProjektAn(db, plan.version, { kuerzel: f.get('kuerzel') ?? '', titel: f.get('titel') ?? '', werte, quelle: 'beim Anlegen eingetragen' });
        await wecke(p.id);
        return void res.writeHead(303, { location: `/p/${p.kuerzel}` }).end();
      }
      if (teile[0] !== 'p' || !teile[1]) throw new Hinweis(404, 'Seite nicht gefunden');
      const [p] = await db.query<Projekt>(`SELECT * FROM projekt WHERE kuerzel = $1`, [teile[1].toUpperCase()]);
      if (!p) throw new Hinweis(404, 'Projekt nicht gefunden');
      zurueck = `/p/${p.kuerzel}`;
      if (req.method === 'GET') {
        if (teile[2] === 'dokument') {
          const d = await dokument(db, p.id, Number(teile[3]));
          return void res.writeHead(200, { 'content-type': 'application/pdf', 'x-content-type-options': 'nosniff', 'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(d.name)}` }).end(Buffer.from(d.inhalt));
        }
        if (teile[2]) throw new Hinweis(404, 'Seite nicht gefunden');
        return void html(await projektseite(db, plan, p, b.arbeitet(p.id), !!b.ki));
      }
      if (p.status !== 'aktiv') throw new Error('Dieses Projekt ist abgeschlossen');
      if (teile[2] === 'ablage') {
        await legeAb(db, p.id, url.searchParams.get('name') || 'Dokument.pdf', new Uint8Array(await koerper(req, 60e6)));
        await wecke(p.id);
        return void res.writeHead(204).end();
      }
      const f = new URLSearchParams((await koerper(req, 1e5)).toString());
      const id = Number(f.get('id')), name = f.get('feld') ?? '';
      switch (teile[2]) {
        case 'fakt':
          await setzeFakt(db, p.id, { feld: name, wert: f.get('wert'), art: 'mensch', quelle: f.get('quelle')?.trim() || 'von dir eingetragen' });
          break;
        case 'liste': {
          const d = feld(name);
          if (d?.typ !== 'liste') throw new Error('Keine Liste');
          const da = [...(((await fakten(db, p.id))[name as FeldName]?.wert as unknown[]) ?? [])];
          if (f.has('weg')) da.pop();
          else if (!f.has('leer')) {
            const zeile = Object.fromEntries(d.spalten!.map((s) => [s.name, f.get(s.name)?.trim() || null]));
            const leer = d.spalten!.filter((s) => s.typ !== 'ja' && s.name !== 'abschlag' && !zeile[s.name]);
            if (leer.length) throw new Error(`Bitte ausfüllen: ${leer.map((s) => s.titel).join(', ')}`);
            da.push(zeile);
          }
          await setzeFakt(db, p.id, { feld: name, wert: da, art: 'mensch', quelle: 'von dir eingetragen' });
          break;
        }
        case 'dokument': {
          if (f.get('was') === 'art') {
            const art = f.get('art') ?? '';
            if (!Object.hasOwn(DOKUMENTARTEN, art)) throw new Error('Bitte eine Art wählen');
            // Andere Art heißt andere Fragen: noch einmal lesen.
            await db.query(`UPDATE dokument SET art = $3, gelesen = CASE WHEN art IS DISTINCT FROM $3 THEN NULL ELSE gelesen END WHERE id = $1 AND projekt_id = $2`, [id, p.id, art]);
          } else if (f.get('was') === 'hand') await db.query(`UPDATE dokument SET gelesen = 'von dir' WHERE id = $1 AND projekt_id = $2`, [id, p.id]);
          else if (f.get('was') === 'ki') {
            if (!(await dokumente(db, p.id)).find((d) => d.id === id)?.art) throw new Error('Bitte zuerst die Art speichern');
            await db.query(`UPDATE dokument SET ki_freigabe = true WHERE id = $1 AND projekt_id = $2`, [id, p.id]);
          }
          break;
        }
        case 'lesung': await waehleLesung(db, p.id, id); break;
        case 'behalten': await behalteWert(db, p.id, name); break;
        case 'gesendet': await alsGesendet(db, p.id, id); break;
        case 'hand': await vonHand(db, plan, p.id, f.get('schritt') ?? '', f.get('notiz') ?? ''); break;
        case 'nochmal': await neuVersuchen(db, p.id, f.get('schritt') ?? ''); break;
        case 'risiko': await akzeptiereRisiko(db, p.id, f.get('ziel') ?? '', f.get('notiz') ?? '', f.get('ja') === '1'); break;
        case 'tor': await entscheideTor(db, plan, p.id, f.get('tor') ?? '', { ja: f.get('ja') === '1', notiz: f.get('notiz') ?? '', betrag: zahlOderNichts(f.get('betrag')), gesehen: f.get('gesehen') ?? '' }); break;
        default: throw new Hinweis(404, 'Aktion nicht gefunden');
      }
      await wecke(p.id);
      res.writeHead(303, { location: zurueck }).end();
    } catch (e) {
      const text = (e as Error).message;
      if (url.pathname.startsWith('/api/') || url.pathname.endsWith('/ablage')) return void res.writeHead(e instanceof Hinweis ? e.code : 400, { 'content-type': 'text/plain; charset=utf-8' }).end(text);
      html(seite('Hinweis', h`<h1>Das ging nicht</h1><p class="k">${text}</p><p><a href="${zurueck}">Zurück</a></p>`), e instanceof Hinweis ? e.code : 400);
    }
  });
}

if (import.meta.main) {
  const db = await oeffneDb({ url: process.env.DATABASE_URL, ordner: process.env.DATEN_ORDNER ?? 'daten/db' });
  const b = new Betrieb(db, ANKAUF, kiAusUmgebung());
  const port = Number(process.env.PORT ?? 4100);
  macheServer(b, { token: process.env.PIPELINE_TOKEN?.trim() }).listen(port, '127.0.0.1', () => console.log(`Fix & Flip läuft: http://localhost:${port} (${b.ki ? 'mit KI' : 'ohne KI'})`));
  const schlag = () => b.herzschlag().catch((e) => console.error('Heartbeat:', e));
  void schlag();
  setInterval(schlag, 15 * 60_000).unref();
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => void db.schliessen().finally(() => process.exit(0)));
}
