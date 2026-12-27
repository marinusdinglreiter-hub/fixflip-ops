import { PDFDocument, StandardFonts } from 'pdf-lib';
import { ANKAUF } from '../src/ankauf/fahrplan.ts';
import { fortschreiten, stand, entscheideTor, vonHand } from '../src/kern/motor.ts';
import { oeffneDb, type Db } from '../src/kern/db.ts';
import { setzeFakt } from '../src/kern/fakten.ts';
import { alsGesendet, legeProjektAn, versand } from '../src/kern/projekt.ts';
import { legeAb } from '../src/kern/dokumente.ts';
import type { Ki } from '../src/ki/ki.ts';

export async function pdf(seiten: string[]): Promise<Uint8Array> {
  const d = await PDFDocument.create(), schrift = await d.embedFont(StandardFonts.Helvetica);
  for (const t of seiten) d.addPage([595, 842]).drawText(t, { x: 40, y: 780, size: 10, font: schrift, lineHeight: 14 });
  return d.save();
}
export const PROTOKOLL = ['Niederschrift der Versammlung vom 12.05.2026 der Gemeinschaft Lindenstr. 12.\nDie Gemeinschaft beschliesst die Dachsanierung.', 'TOP 4: Es wird eine Sonderumlage von 48.000 Euro beschlossen, faellig am 01.03.2027.\nDie Ruecklage betraegt 62.500 Euro zum Jahresende.'];

/** Alles für T2 außer Dokumenten. */
export const WERTE: Record<string, unknown> = {
  adresse: 'Lindenstr. 12', stadt: 'Ingolstadt', kaufpreis: 150_000, wohnflaeche: 75, zimmer: 3, baujahr: 1978, energieausweis: '140 kWh, E', heizung: 'Gas 2009', elektrik: 'alt',
  massnahmen: [{ was: 'Bad neu', art: 'leitung' }, { was: 'Streichen', art: 'oberflaeche' }], weg_wartezeit: 2, grundbuch_datum: '2026-12-01', abteilung_2: 'keine', abteilung_3: 'Grundschuld, wird gelöscht',
  miteigentumsanteil: '75/1000', gemeinschaftsordnung: 'keine Besonderheiten', hausgeld: 280, hausgeld_nicht_umlage: 90, ruecklage: 62_500, sonderumlagen: '48.000 € Dach', sonderumlage_anteil: 3600,
  verwalterzustimmung: false, vermietet: false, milieuschutz: 'nein, Stadt gefragt', baulasten: 'keine', denkmalschutz: false, verkaufsgrund: 'Umzug', eigentuemer: 'eine Person', besichtigung: 'wie erwartet',
  vergleichspreise: [3900, 4000, 4200].map((x) => ({ eur_qm: x, abschlag: 0, quelle: 'Gutachterausschuss 2026', beurkundet: true })), maklerwerte: [{ eur_qm: 4000, quelle: 'Makler A' }],
  sanierung: [{ gewerk: 'Bad', betrag: 20_000, gross: true }, { gewerk: 'Maler', betrag: 3_000, gross: false }], angebote: [{ gewerk: 'bad', firma: 'Huber', betrag: 19_500 }, { gewerk: 'Bad', firma: 'Maier', betrag: 21_000 }],
  maklerprovision: 3.57, zins: 6, beleihung: 70, eigenkapital: 130_000, vorlaufkosten: 3000, miete_plan_b: 950,
};
export const JETZT = new Date('2026-12-27T10:00:00Z');

export class Probe {
  db!: Db; id!: number; ki: Ki | null = null;
  static async neu(ki: Ki | null = null): Promise<Probe> {
    const p = new Probe();
    p.ki = ki;
    p.db = await oeffneDb();
    p.id = (await legeProjektAn(p.db, 1, { kuerzel: 'LIN12', titel: 'Lindenstr. 12' })).id;
    await p.weiter();
    return p;
  }
  weiter() { return fortschreiten(this.db, ANKAUF, this.id, { ki: this.ki, jetzt: JETZT }); }
  async setze(w: Record<string, unknown>) { for (const [feld, wert] of Object.entries(w)) await setzeFakt(this.db, this.id, { feld, wert, art: 'mensch', quelle: 'Test' }); await this.weiter(); }
  async s(id: string) { return (await stand(this.db, this.id)).get(id)!; }
  async hand(id: string) { await vonHand(this.db, ANKAUF, this.id, id, 'von Hand geprüft'); await this.weiter(); }
  async sende() { const v = (await versand(this.db, this.id)).find((x) => x.status === 'entwurf')!; await alsGesendet(this.db, this.id, v.id, JETZT); await this.weiter(); }
  async tor(tor: string, o: { ja?: boolean; betrag?: number; notiz?: string } = {}) { await entscheideTor(this.db, ANKAUF, this.id, tor, { ja: o.ja ?? true, betrag: o.betrag, notiz: o.notiz, gesehen: (await this.s(tor)).eingabe_hash! }); await this.weiter(); }
  async ablage(name: string, seiten: string[], o: { hand?: boolean; ki?: boolean } = {}) {
    const { id } = await legeAb(this.db, this.id, name, await pdf(seiten));
    if (o.hand) await this.db.query(`UPDATE dokument SET gelesen = 'von dir' WHERE id = $1`, [id]);
    if (o.ki) await this.db.query(`UPDATE dokument SET ki_freigabe = true WHERE id = $1`, [id]);
    await this.weiter();
    return id;
  }
  /** Bis kurz vor den Council. */
  async bisCouncil() { await this.sende(); await this.ablage('Protokoll 2026.pdf', PROTOKOLL, { hand: true }); await this.setze(WERTE); }
}
