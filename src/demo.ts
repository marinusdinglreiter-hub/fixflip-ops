/** Vorführung mit erfundenen Zahlen, nur im Arbeitsspeicher: npm run demo → http://localhost:4101 */
import { ANKAUF } from './ankauf/fahrplan.ts';
import { Betrieb } from './betrieb.ts';
import { oeffneDb } from './kern/db.ts';
import { alsGesendet, legeProjektAn } from './kern/projekt.ts';
import { macheServer } from './server.ts';

const db = await oeffneDb(process.env.DATABASE_URL ? { url: process.env.DATABASE_URL } : {});
const quelle = 'erfunden für die Vorführung';
const p = await legeProjektAn(db, ANKAUF.version, { kuerzel: 'DEMO1', titel: 'Beispielwohnung Ingolstadt (erfunden)', quelle, werte: {
  adresse: 'Musterstr. 12', stadt: 'Ingolstadt', kaufpreis: 165_000, wohnflaeche: 75, zimmer: 3, baujahr: 1978, markt_schaetzung: 4000, energieausweis: '140 kWh/m², Klasse E', heizung: 'Gas, 2009', elektrik: 'alt, ohne FI',
  massnahmen: [{ was: 'Bad neu', art: 'leitung' }, { was: 'Böden und Wände', art: 'oberflaeche' }], weg_wartezeit: 2, grundbuch_datum: new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10),
  abteilung_2: 'keine', abteilung_3: 'Grundschuld, wird gelöscht', miteigentumsanteil: '75/1000', gemeinschaftsordnung: 'keine Besonderheiten', hausgeld: 280, hausgeld_nicht_umlage: 90, ruecklage: 62_500,
  sonderumlagen: '48.000 € für das Dach', sonderumlage_anteil: 3600, verwalterzustimmung: false, vermietet: false, milieuschutz: 'nein', baulasten: 'keine', denkmalschutz: false, verkaufsgrund: 'Umzug', eigentuemer: 'eine Person',
  besichtigung: 'Bad verbraucht, sonst wie erwartet', vergleichspreise: [3900, 4000, 4200].map((eur_qm) => ({ eur_qm, abschlag: 0, quelle: 'erfunden', beurkundet: true })), maklerwerte: [{ eur_qm: 4000, quelle: 'erfunden' }],
  sanierung: [{ gewerk: 'Bad', betrag: 20_000, gross: true }, { gewerk: 'Elektrik', betrag: 9_000, gross: true }, { gewerk: 'Maler', betrag: 3_000, gross: false }],
  angebote: [{ gewerk: 'Bad', firma: 'A', betrag: 19_500 }, { gewerk: 'Bad', firma: 'B', betrag: 21_000 }, { gewerk: 'Elektrik', firma: 'C', betrag: 8_800 }, { gewerk: 'Elektrik', firma: 'D', betrag: 9_900 }],
  maklerprovision: 3.57, zins: 6, beleihung: 70, eigenkapital: 130_000, vorlaufkosten: 3000, miete_plan_b: 950,
} });
const b = new Betrieb(db, ANKAUF, null);
await b.wecke(p.id);
await alsGesendet(db, p.id, 1);
await db.query(`INSERT INTO dokument (projekt_id, name, art, inhalt, pruefsumme, seiten, gelesen) VALUES ($1,'Protokoll (Platzhalter).pdf','protokoll',$2,'demo','[""]','von dir')`, [p.id, Buffer.from('%PDF-1.4')]);
await b.herzschlag();
macheServer(b).listen(4101, '127.0.0.1', () => console.log('Vorführung: http://localhost:4101 (erfundene Zahlen, nichts wird gespeichert)'));
