/**
 * Der Fahrplan-Motor (Rolle „Delegierer“). Er kennt nur Schritte und Voraussetzungen:
 * - ein Schritt startet erst, wenn alles fertig ist, worauf er wartet
 * - ein Schritt ist erst fertig, wenn sein Kriterium geprüft ist
 * - ändert sich eine Eingabe, gilt der Schritt als veraltet und läuft neu, ebenso alles danach
 * - Tore öffnet nur eine Entscheidung zu genau diesen Eingaben
 */
import type { Db } from './db.ts';
import { fakten, type Fakten } from './fakten.ts';
import { hash } from './hash.ts';
import type { FeldName } from '../regeln/felder.ts';
import type { Ki } from '../ki/ki.ts';

export interface Projekt { id: number; kuerzel: string; titel: string; status: string; fahrplan: string; vorlage: number; erstellt: Date }
export interface Kontext {
  db: Db; projekt: Projekt; f: Fakten;
  /** Ergebnisse der Schritte, auf die gewartet wird. */
  von: (schritt: string) => any;
  /** Hast du diesen Punkt bewusst als Risiko akzeptiert? */
  risiko: (ziel: string) => boolean;
  ki: Ki | null; jetzt: Date;
}
export type Ergebnis =
  | { art: 'fertig'; daten: unknown; karte: string }
  /** Es fehlt etwas von außen. */
  | { art: 'wartet'; grund: string; bis?: Date }
  /** Braucht dich: Widerspruch, dritter Fehlversuch, Mangel. */
  | { art: 'marinus'; grund: string };

export interface Schritt {
  id: string; titel: string; wer: 'Code' | 'KI' | 'Du' | 'Tor';
  wartetAuf: string[];
  felder?: FeldName[];
  /** Weitere Eingaben, etwa die Liste der Dokumente. */
  extra?: (k: Kontext) => Promise<unknown>;
  /** Darf von Hand abgehakt werden, solange keine KI eingerichtet ist oder sie scheitert. */
  vonHand?: true;
  lauf?: (k: Kontext) => Promise<Ergebnis>;
  /** Nur bei Toren: Warum diese Freigabe nicht geht, sonst null. */
  torRegel?: (e: { betrag?: number; notiz?: string }, von: (schritt: string) => any) => string | null;
}
export interface Fahrplan { name: string; version: number; schritte: Schritt[] }
export interface SchrittStand {
  id: string; status: 'offen' | 'wartet' | 'marinus' | 'bereit' | 'fertig'; eingabe_hash: string | null;
  ergebnis: any; karte: string | null; grund: string | null; naechste_pruefung: Date | null; geaendert: Date;
}
export interface Entscheidung { id: number; art: string; ziel: string; ja: boolean; notiz: string | null; betrag: string | null; eingabe_hash: string | null; erstellt: Date }

export const KARTE_WOERTER = 150;

/** Prüft beim Start: keine unbekannten oder rückwärts gerichteten Voraussetzungen, also auch keine Kreise. */
export function pruefeFahrplan(p: Fahrplan): void {
  const da = new Set<string>();
  for (const s of p.schritte) {
    for (const w of s.wartetAuf) if (!da.has(w)) throw new Error(`Schritt ${s.id} wartet auf ${w}, der nicht davor steht`);
    if (da.has(s.id)) throw new Error(`Schritt ${s.id} doppelt`);
    if (s.wer !== 'Tor' && !s.lauf) throw new Error(`Schritt ${s.id} ohne Lauf`);
    da.add(s.id);
  }
}

export const stand = async (db: Db, projekt: number) =>
  new Map((await db.query<SchrittStand>(`SELECT * FROM schritt WHERE projekt_id = $1`, [projekt])).map((s) => [s.id, s]));

async function speichere(db: Db, projekt: number, id: string, s: { status: SchrittStand['status']; hash: string | null; ergebnis?: unknown; karte?: string; grund?: string; bis?: Date }): Promise<void> {
  await db.query(
    `INSERT INTO schritt (projekt_id, id, status, eingabe_hash, ergebnis, karte, grund, naechste_pruefung) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8)
     ON CONFLICT (projekt_id, id) DO UPDATE SET status = $3, eingabe_hash = $4, ergebnis = $5::jsonb, karte = $6, grund = $7, naechste_pruefung = $8,
       geaendert = CASE WHEN (schritt.status, schritt.eingabe_hash, schritt.grund) IS DISTINCT FROM ($3::text, $4::text, $7::text) THEN now() ELSE schritt.geaendert END`,
    [projekt, id, s.status, s.hash, s.ergebnis === undefined ? null : JSON.stringify(s.ergebnis), s.karte ?? null, s.grund ?? null, s.bis ?? null],
  );
}

/** Bringt ein Projekt so weit wie möglich voran. Mehrfach aufrufen schadet nicht. */
export async function fortschreiten(db: Db, plan: Fahrplan, projektId: number, o: { ki?: Ki | null; jetzt?: Date } = {}): Promise<void> {
  const [projekt] = await db.query<Projekt>(`SELECT * FROM projekt WHERE id = $1`, [projektId]);
  if (!projekt || projekt.status !== 'aktiv') return;
  // Zweiter Durchgang nur, wenn der erste etwas geändert hat (ein Leser schreibt z. B. neue Fakten).
  for (let runde = 0, vorher = ''; runde < 5; runde++) {
    await einDurchgang(db, plan, projekt, o);
    const [p] = await db.query<Projekt>(`SELECT * FROM projekt WHERE id = $1`, [projektId]);
    if (p!.status !== 'aktiv') return;
    const jetzt = hash([[...(await stand(db, projektId)).values()].map((s) => [s.id, s.status, s.eingabe_hash, s.grund]), Object.values(await fakten(db, projektId)).map((f) => f!.id)]);
    if (jetzt === vorher) return;
    vorher = jetzt;
  }
}

async function einDurchgang(db: Db, plan: Fahrplan, projekt: Projekt, o: { ki?: Ki | null; jetzt?: Date }): Promise<void> {
  const alt = await stand(db, projekt.id);
  const neu = new Map<string, { fertig: boolean; daten: unknown }>();
  for (const s of plan.schritte) {
    const vorher = alt.get(s.id);
    if (!s.wartetAuf.every((w) => neu.get(w)?.fertig)) {
      const fehlt = s.wartetAuf.filter((w) => !neu.get(w)?.fertig).map((w) => plan.schritte.find((x) => x.id === w)!.titel);
      // War er schon fertig, ist sein Ergebnis jetzt nicht mehr gültig.
      await speichere(db, projekt.id, s.id, { status: 'offen', hash: null, grund: `Wartet auf: ${fehlt.join(', ')}` });
      neu.set(s.id, { fertig: false, daten: null });
      continue;
    }
    // Fakten und Entscheidungen je Schritt frisch lesen: Ein Schritt davor kann sie geändert haben.
    const f = await fakten(db, projekt.id);
    const entscheidungen = await db.query<Entscheidung>(`SELECT * FROM entscheidung WHERE projekt_id = $1 ORDER BY id`, [projekt.id]);
    const letzte = (art: string, ziel: string) => entscheidungen.findLast((e) => e.art === art && e.ziel === ziel);
    const k: Kontext = {
      db, projekt, f, ki: o.ki ?? null, jetzt: o.jetzt ?? new Date(),
      von: (id) => {
        if (!s.wartetAuf.includes(id)) throw new Error(`${s.id} benutzt ${id}, ohne darauf zu warten`);
        return neu.get(id)!.daten;
      },
      risiko: (ziel) => letzte('risiko', ziel)?.ja === true,
    };
    const h = hash({
      plan: plan.version, schritt: s.id,
      von: s.wartetAuf.map((w) => neu.get(w)!.daten),
      f: Object.fromEntries((s.felder ?? []).map((n) => [n, f[n] ? [f[n]!.wert, f[n]!.art] : null])),
      risiken: entscheidungen.filter((e) => e.art === 'risiko').map((e) => [e.ziel, e.ja]),
      extra: s.extra ? await s.extra(k) : null,
    });

    if (s.wer === 'Tor') {
      const e = letzte('tor', s.id);
      if (e?.ja && e.eingabe_hash === h) {
        const daten = { ja: true, betrag: e.betrag === null ? null : Number(e.betrag), notiz: e.notiz };
        await speichere(db, projekt.id, s.id, { status: 'fertig', hash: h, ergebnis: daten, karte: `Von dir freigegeben${e.betrag ? ` bis ${Number(e.betrag).toLocaleString('de-DE')} €` : ''}` });
        neu.set(s.id, { fertig: true, daten });
      } else {
        const grund = e?.ja ? 'Deine Freigabe gilt nicht mehr: Die Eingaben haben sich seitdem geändert' : 'Deine Entscheidung';
        await speichere(db, projekt.id, s.id, { status: 'bereit', hash: h, grund });
        neu.set(s.id, { fertig: false, daten: null });
      }
      continue;
    }

    if (vorher?.status === 'fertig' && vorher.eingabe_hash === h) {
      neu.set(s.id, { fertig: true, daten: vorher.ergebnis });
      continue;
    }
    const hand = s.vonHand ? letzte('hand', s.id) : undefined;
    let r: Ergebnis;
    if (hand?.ja && hand.eingabe_hash === h) r = { art: 'fertig', daten: { vonHand: true, notiz: hand.notiz }, karte: `Von dir erledigt: ${hand.notiz}` };
    // Scheitert ein KI-Schritt an denselben Eingaben, wird er nicht endlos wiederholt.
    else if (vorher?.status === 'marinus' && vorher.eingabe_hash === h && s.wer === 'KI') r = { art: 'marinus', grund: vorher.grund ?? '' };
    else {
      try {
        r = await s.lauf!(k);
      } catch (e) {
        r = { art: 'marinus', grund: `Technischer Fehler: ${(e as Error).message}` };
      }
    }
    if (r.art === 'fertig' && r.karte.split(/\s+/).length > KARTE_WOERTER) r = { art: 'marinus', grund: `Karte länger als ${KARTE_WOERTER} Wörter` };
    if (r.art === 'fertig') {
      // Wie nach dem Speichern: gleiche Form im Hash wie beim nächsten Durchgang.
      const daten = JSON.parse(JSON.stringify(r.daten ?? null));
      await speichere(db, projekt.id, s.id, { status: 'fertig', hash: h, ergebnis: daten, karte: r.karte });
      neu.set(s.id, { fertig: true, daten });
    } else {
      await speichere(db, projekt.id, s.id, { status: r.art, hash: h, grund: r.grund, bis: r.art === 'wartet' ? r.bis : undefined });
      neu.set(s.id, { fertig: false, daten: null });
    }
  }
}

/** Entscheidung an einem Tor. Geht nur, wenn das Tor bereit ist und du genau diesen Stand gesehen hast. */
export async function entscheideTor(db: Db, plan: Fahrplan, projekt: number, tor: string, e: { ja: boolean; notiz?: string; betrag?: number; gesehen: string }): Promise<void> {
  if (plan.schritte.find((s) => s.id === tor)?.wer !== 'Tor') throw new Error(`${tor} ist kein Tor`);
  await db.tx(async (t) => {
    const [s] = await t.query<SchrittStand>(`SELECT * FROM schritt WHERE projekt_id = $1 AND id = $2 FOR UPDATE`, [projekt, tor]);
    if (s?.status !== 'bereit') throw new Error(`Tor ${tor} ist noch nicht bereit`);
    if (s.eingabe_hash !== e.gesehen) throw new Error('Der Stand hat sich gerade geändert. Bitte neu ansehen und dann entscheiden.');
    if (e.ja) {
      const alle = await stand(t, projekt);
      const grund = plan.schritte.find((x) => x.id === tor)!.torRegel?.(e, (id) => alle.get(id)?.ergebnis);
      if (grund) throw new Error(grund);
    }
    await t.query(`INSERT INTO entscheidung (projekt_id, art, ziel, ja, notiz, betrag, eingabe_hash) VALUES ($1,'tor',$2,$3,$4,$5,$6)`, [projekt, tor, e.ja, e.notiz ?? null, e.betrag ?? null, s.eingabe_hash]);
    if (!e.ja) await t.query(`UPDATE projekt SET status = 'abgesagt' WHERE id = $1`, [projekt]);
  });
}

/** Punkt bewusst als Risiko akzeptieren (oder das zurücknehmen). */
export async function akzeptiereRisiko(db: Db, projekt: number, ziel: string, notiz: string, ja = true): Promise<void> {
  if (ja && notiz.trim().length < 5) throw new Error('Bitte kurz begründen, warum du das Risiko annimmst');
  await db.query(`INSERT INTO entscheidung (projekt_id, art, ziel, ja, notiz) VALUES ($1,'risiko',$2,$3,$4)`, [projekt, ziel, ja, notiz]);
}

/** Einen Schritt von Hand abhaken. Gilt nur für die heutigen Eingaben. */
export async function vonHand(db: Db, plan: Fahrplan, projekt: number, id: string, notiz: string): Promise<void> {
  if (!plan.schritte.find((s) => s.id === id)?.vonHand) throw new Error(`${id} lässt sich nicht von Hand abhaken`);
  if (notiz.trim().length < 5) throw new Error('Bitte kurz notieren, was du geprüft hast');
  const s = (await stand(db, projekt)).get(id);
  if (!s?.eingabe_hash || s.status === 'fertig') throw new Error('Dieser Schritt ist gerade nicht dran');
  await db.query(`INSERT INTO entscheidung (projekt_id, art, ziel, ja, notiz, eingabe_hash) VALUES ($1,'hand',$2,true,$3,$4)`, [projekt, id, notiz, s.eingabe_hash]);
}

/** Einen gescheiterten KI-Schritt noch einmal laufen lassen. */
export async function neuVersuchen(db: Db, projekt: number, id: string): Promise<void> {
  await db.query(`UPDATE schritt SET eingabe_hash = NULL WHERE projekt_id = $1 AND id = $2 AND status = 'marinus'`, [projekt, id]);
}
