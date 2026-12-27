/** Dokumentenablage: Prüfsumme gegen Dubletten, Text je Seite, Art nach Regeln. */
import { createHash } from 'node:crypto';
import { extractText, getDocumentProxy } from 'unpdf';
import type { Db } from './db.ts';
import type { Dokumentart } from '../regeln/felder.ts';

export interface Fund { text: string; seite: number; zitat: string; schwere: 'hoch' | 'mittel' | 'niedrig' }
export interface Dokument {
  id: number; projekt_id: number; name: string; art: Dokumentart | null; inhalt: Uint8Array; seiten: string[];
  ki_freigabe: boolean; gelesen: string | null; funde: Fund[]; erstellt: Date;
}
export type DokumentKopf = Omit<Dokument, 'inhalt' | 'seiten'> & { anzahl: number };

const REGELN: [Dokumentart, RegExp][] = [
  ['kaufvertrag', /kaufvertrag|urkundenentwurf/i],
  ['grundbuch', /grundbuch(auszug|blatt)?/i],
  ['teilungserklaerung', /teilungserkl|gemeinschaftsordnung|aufteilungsplan/i],
  ['protokoll', /protokoll|niederschrift|beschluss-?sammlung/i],
  ['wirtschaftsplan', /wirtschaftsplan|jahresabrechnung|hausgeld|einzelabrechnung/i],
  ['energieausweis', /energieausweis|energie-?bedarf/i],
  ['mietvertrag', /mietvertrag/i],
  ['expose', /expos[eé]|objektbeschreibung/i],
];
/** Art aus dem Dateinamen, sonst aus dem Kopf der ersten Seite. Unklar = null, dann wählst du sie aus. */
export function erkenneArt(name: string, seiten: string[]): Dokumentart | null {
  const kopf = (seiten[0] ?? '').slice(0, 400);
  for (const text of [name, kopf]) {
    const treffer = REGELN.filter(([, r]) => r.test(text)).map(([a]) => a);
    if (treffer.length === 1) return treffer[0]!;
  }
  return null;
}

export async function legeAb(db: Db, projekt: number, name: string, inhalt: Uint8Array): Promise<{ id: number; neu: boolean }> {
  if (Buffer.from(inhalt.subarray(0, 5)).toString() !== '%PDF-') throw new Error('Bitte nur PDF-Dateien ablegen');
  const pruefsumme = createHash('sha256').update(inhalt).digest('hex');
  const [da] = await db.query<{ id: number }>(`SELECT id FROM dokument WHERE projekt_id = $1 AND pruefsumme = $2`, [projekt, pruefsumme]);
  if (da) return { id: da.id, neu: false };
  // Kopie übergeben: Die Bibliothek leert sonst den Puffer.
  const { text } = await extractText(await getDocumentProxy(new Uint8Array(inhalt)), { mergePages: false });
  const seiten = text.map((s) => s.replaceAll('\u0000', ''));
  const [d] = await db.query<{ id: number }>(
    `INSERT INTO dokument (projekt_id, name, art, inhalt, pruefsumme, seiten) VALUES ($1,$2,$3,$4,$5,$6::jsonb) RETURNING id`,
    [projekt, name.slice(0, 200), erkenneArt(name, seiten), Buffer.from(inhalt), pruefsumme, JSON.stringify(seiten)],
  );
  return { id: d!.id, neu: true };
}

/** Ohne Inhalt, für Listen und Fahrplan. */
export const dokumente = (db: Db, projekt: number) =>
  db.query<DokumentKopf>(`SELECT id, projekt_id, name, art, ki_freigabe, gelesen, funde, erstellt, jsonb_array_length(seiten) AS anzahl FROM dokument WHERE projekt_id = $1 ORDER BY id`, [projekt]);
export async function dokument(db: Db, projekt: number, id: number): Promise<Dokument> {
  const [d] = await db.query<Dokument>(`SELECT * FROM dokument WHERE id = $1 AND projekt_id = $2`, [id, projekt]);
  if (!d) throw new Error('Dokument nicht gefunden');
  return d;
}
