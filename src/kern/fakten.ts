/** Fakten mit Herkunft. Neue Werte ersetzen alte nur im Status, gelöscht wird nichts. */
import type { Db } from './db.ts';
import { stabil } from './hash.ts';
import { feld, leseWert, wertFehler, type FeldName } from '../regeln/felder.ts';

export type Faktart = 'beleg' | 'mensch' | 'annahme' | 'regel';
export interface Fakt {
  id: number; feld: string; wert: unknown; art: Faktart; quelle: string | null;
  dokument_id: number | null; seite: number | null; zitat: string | null; modell: string | null;
  /** vorschlag = erst einmal gelesen, konflikt = zwei Lesungen widersprechen sich */
  status: 'gueltig' | 'vorschlag' | 'konflikt' | 'ersetzt'; erstellt: Date;
}
export type Fakten = Partial<Record<FeldName, Fakt>>;

export async function setzeFakt(
  db: Db, projekt: number,
  f: { feld: string; wert: unknown; art: Faktart; quelle?: string; dokument_id?: number; seite?: number; zitat?: string; modell?: string; status?: 'gueltig' | 'vorschlag' | 'konflikt' },
): Promise<void> {
  const fehler = wertFehler(f.feld, f.wert);
  if (fehler) throw new Error(fehler);
  if (f.art === 'beleg' && !(f.dokument_id && f.seite && f.zitat)) throw new Error(`${f.feld}: Beleg ohne Fundstelle`);
  const d = feld(f.feld)!;
  const wert = d.typ === 'liste'
    ? (f.wert as Record<string, unknown>[]).map((z) => Object.fromEntries((d.spalten ?? []).map((s) => [s.name, leseWert(s.typ, z[s.name])])))
    : leseWert(d.typ, f.wert);
  const status = f.status ?? 'gueltig';
  await db.tx(async (t) => {
    // Ein geprüfter Wert löst alles Frühere ab. Ein Vorschlag lässt den geprüften Wert stehen.
    if (status === 'gueltig') await t.query(`UPDATE fakt SET status = 'ersetzt' WHERE projekt_id = $1 AND feld = $2 AND status <> 'ersetzt'`, [projekt, f.feld]);
    await t.query(
      `INSERT INTO fakt (projekt_id, feld, wert, art, quelle, dokument_id, seite, zitat, modell, status) VALUES ($1,$2,$3::jsonb,$4,$5,$6,$7,$8,$9,$10)`,
      [projekt, f.feld, JSON.stringify(wert), f.art, f.quelle ?? null, f.dokument_id ?? null, f.seite ?? null, f.zitat ?? null, f.modell ?? null, status],
    );
  });
}

export async function fakten(db: Db, projekt: number): Promise<Fakten> {
  const z = await db.query<Fakt>(`SELECT * FROM fakt WHERE projekt_id = $1 AND status = 'gueltig' ORDER BY id`, [projekt]);
  return Object.fromEntries(z.map((f) => [f.feld, f])) as Fakten;
}

export const offeneLesungen = (db: Db, projekt: number) =>
  db.query<Fakt>(`SELECT * FROM fakt WHERE projekt_id = $1 AND status IN ('vorschlag','konflikt') ORDER BY feld, id`, [projekt]);

/** Du entscheidest zwischen zwei Lesungen. */
export async function waehleLesung(db: Db, projekt: number, faktId: number): Promise<void> {
  await db.tx(async (t) => {
    const [f] = await t.query<Fakt>(`SELECT * FROM fakt WHERE id = $1 AND projekt_id = $2 AND status IN ('vorschlag','konflikt')`, [faktId, projekt]);
    if (!f) throw new Error('Diese Lesung gibt es nicht mehr');
    await t.query(`UPDATE fakt SET status = 'ersetzt' WHERE projekt_id = $1 AND feld = $2 AND id <> $3 AND status <> 'ersetzt'`, [projekt, f.feld, faktId]);
    await t.query(`UPDATE fakt SET status = 'gueltig', quelle = coalesce(quelle || ' · ', '') || 'von dir bestätigt' WHERE id = $1`, [faktId]);
  });
}

/** Zahl eines Fakts oder null. */
export const zahl = (f: Fakten, name: FeldName): number | null => (typeof f[name]?.wert === 'number' ? (f[name]!.wert as number) : null);
export const liste = <T>(f: Fakten, name: FeldName): T[] => (Array.isArray(f[name]?.wert) ? (f[name]!.wert as T[]) : []);
/** Gleicher Inhalt, Groß-/Kleinschreibung und Leerzeichen egal. */
export const gleich = (a: unknown, b: unknown): boolean => {
  const n = (x: unknown) => (typeof x === 'string' ? x.toLowerCase().replace(/[\s.,;:()„“"'-]+/g, ' ').trim() : stabil(x));
  return n(a) === n(b);
};

/** Du bleibst beim geltenden Wert und verwirfst die abweichenden Lesungen. */
export async function behalteWert(db: Db, projekt: number, feldName: string): Promise<void> {
  const [da] = await db.query(`SELECT id FROM fakt WHERE projekt_id = $1 AND feld = $2 AND status = 'gueltig'`, [projekt, feldName]);
  if (!da) throw new Error('Es gibt noch keinen geltenden Wert');
  await db.query(`UPDATE fakt SET status = 'ersetzt' WHERE projekt_id = $1 AND feld = $2 AND status IN ('vorschlag','konflikt')`, [projekt, feldName]);
}
