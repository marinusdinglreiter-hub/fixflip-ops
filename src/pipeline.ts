/** Übernahme aus der WG-Deal-Pipeline: ein Eintrag aus data/inbox.json wird ein Projekt. Werte aus der Anzeige gelten als Annahme, bis sie belegt sind. */
import { z } from 'zod';
import type { Db } from './kern/db.ts';
import { legeProjektAn } from './kern/projekt.ts';
import type { Projekt } from './kern/motor.ts';

const Eintrag = z.object({
  key: z.string().min(1),
  listing: z.object({ title: z.string().optional(), address: z.string().optional() }).loose(),
  parsed: z.object({ city: z.string().optional(), purchasePrice: z.number().nullish(), livingAreaSqm: z.number().nullish(), rooms: z.number().nullish() }).loose(),
  screening: z.object({ exitEurPerSqmMarket: z.number().nullish() }).loose().optional(),
});

export async function ausPipeline(db: Db, vorlage: number, roh: unknown): Promise<Projekt> {
  const e = Eintrag.parse(roh), adresse = e.listing.address?.trim() ?? '';
  const [da] = await db.query<Projekt>(`SELECT * FROM projekt WHERE quelle = $1`, [e.key]);
  if (da) return da;
  // Kürzel aus Straße (sonst Ort) und nächster freier Nummer: LIN1, LIN2 …
  const buchstaben = `${adresse || e.parsed.city || 'OBJ'}`.toUpperCase().replace(/[^A-ZÄÖÜ]/g, '').slice(0, 3).padEnd(3, 'X');
  const [n] = await db.query<{ n: number }>(`SELECT coalesce(max(substring(kuerzel from '\\d+$')::int), 0) + 1 AS n FROM projekt WHERE kuerzel ~ $1`, [`^${buchstaben}\\d+$`]);
  return legeProjektAn(db, vorlage, {
    kuerzel: `${buchstaben}${n!.n}`, titel: e.listing.title?.trim() || adresse || e.key, schluessel: e.key, art: 'annahme', quelle: 'aus der Anzeige, noch nicht belegt',
    werte: { adresse, stadt: e.parsed.city, kaufpreis: e.parsed.purchasePrice, wohnflaeche: e.parsed.livingAreaSqm, zimmer: e.parsed.rooms, markt_schaetzung: e.screening?.exitEurPerSqmMarket },
  });
}
