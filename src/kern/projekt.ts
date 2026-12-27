/** Projekte anlegen („Klon“): eigener Stand, eigene Fakten, eigene Entscheidungen. Der Fahrplan selbst liegt im Code. */
import type { Db } from './db.ts';
import { ANNAHMEN } from '../regeln/annahmen.ts';
import { setzeFakt, type Faktart } from './fakten.ts';
import type { FeldName } from '../regeln/felder.ts';
import type { Projekt } from './motor.ts';

export interface Neu { kuerzel: string; titel: string; werte?: Partial<Record<FeldName, unknown>>; art?: Faktart; quelle?: string; schluessel?: string }

/** Das Anlegen ist Tor T1: Nur du bestätigst einen Treffer. */
export async function legeProjektAn(db: Db, vorlage: number, n: Neu): Promise<Projekt> {
  const kuerzel = n.kuerzel.trim().toUpperCase();
  if (!/^[A-ZÄÖÜ]{2,5}\d{1,4}$/.test(kuerzel)) throw new Error('Kürzel bitte wie LIN12: zwei bis fünf Buchstaben und eine Zahl');
  if (!n.titel.trim()) throw new Error('Bitte einen Titel angeben');
  return db.tx(async (t) => {
    const [p] = await t.query<Projekt>(`INSERT INTO projekt (kuerzel, titel, vorlage, quelle) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING *`, [kuerzel, n.titel.trim(), vorlage, n.schluessel ?? null]);
    if (!p) throw new Error(`${kuerzel} gibt es schon, oder diese Anzeige ist bereits ein Projekt`);
    await t.query(`INSERT INTO entscheidung (projekt_id, art, ziel, ja, notiz) VALUES ($1,'tor','T1',true,'Projekt angelegt')`, [p.id]);
    for (const [feld, wert] of Object.entries(n.werte ?? {})) if (wert !== null && wert !== undefined && wert !== '') await setzeFakt(t, p.id, { feld, wert, art: n.art ?? 'mensch', quelle: n.quelle ?? 'von dir' });
    return p;
  });
}

export interface Versand { id: number; zweck: string; betreff: string; text: string; status: 'entwurf' | 'gesendet' | 'verworfen'; frist: Date | null; erstellt: Date }
export const versand = (db: Db, projekt: number) => db.query<Versand>(`SELECT * FROM versand WHERE projekt_id = $1 ORDER BY id`, [projekt]);

/** Legt einen Entwurf ab. Ein offener Entwurf zum selben Zweck wird aktualisiert, damit sich nichts stapelt. */
export async function entwurf(db: Db, projekt: number, zweck: string, betreff: string, text: string): Promise<void> {
  const [offen] = await db.query<{ id: number }>(`SELECT id FROM versand WHERE projekt_id = $1 AND zweck = $2 AND status = 'entwurf'`, [projekt, zweck]);
  if (offen) await db.query(`UPDATE versand SET betreff = $2, text = $3 WHERE id = $1`, [offen.id, betreff, text]);
  else await db.query(`INSERT INTO versand (projekt_id, zweck, betreff, text) VALUES ($1,$2,$3,$4)`, [projekt, zweck, betreff, text]);
}
/** Das System verschickt selbst nichts. Du schickst ab und meldest es hier. */
export async function alsGesendet(db: Db, projekt: number, id: number, jetzt = new Date()): Promise<void> {
  const frist = new Date(jetzt.getTime() + ANNAHMEN.antwortTage * 864e5);
  const r = await db.query(`UPDATE versand SET status = 'gesendet', frist = $3 WHERE id = $1 AND projekt_id = $2 AND status = 'entwurf' RETURNING id`, [id, projekt, frist]);
  if (!r.length) throw new Error('Dieser Entwurf ist nicht mehr offen');
}
