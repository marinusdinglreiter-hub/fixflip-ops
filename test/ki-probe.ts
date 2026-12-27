/**
 * Probelauf mit echter KI und erfundenen Unterlagen: npm run ki:probe
 * Die richtigen Werte sind bekannt. So siehst du vor dem ersten echten Dokument, ob Lesen, Zweitlesen, Council und Prüfer arbeiten.
 */
import { pathToFileURL } from 'node:url';
import { dokumente } from '../src/kern/dokumente.ts';
import { fakten } from '../src/kern/fakten.ts';
import { kiAusUmgebung, type Ki } from '../src/ki/ki.ts';
import { Probe, PROTOKOLL, WERTE } from './hilfe.ts';

const PLAN = ['Wirtschaftsplan 2027, Gemeinschaft Lindenstr. 12, Einheit 4 (erfunden)\nHausgeld gesamt monatlich: 280,00 Euro\ndavon nicht umlagefaehig: 90,00 Euro\nBestand der Erhaltungsruecklage: 62.500 Euro'];
const SOLL = { hausgeld: 280, hausgeld_nicht_umlage: 90, ruecklage: 62_500 } as const;

export async function probe(ki: Ki): Promise<{ zeilen: string[]; ok: boolean }> {
  const p = await Probe.neu(ki), zeilen: string[] = [];
  let ok = true;
  const melde = (gut: boolean, t: string) => { ok &&= gut; zeilen.push(`${gut ? 'ok    ' : 'FEHLER'} ${t}`); };
  await p.sende();
  await p.ablage('Protokoll 2026.pdf', PROTOKOLL, { ki: true });
  await p.ablage('Wirtschaftsplan 2027.pdf', PLAN, { ki: true });
  const f = await fakten(p.db, p.id);
  for (const [n, soll] of Object.entries(SOLL)) { const x = f[n as keyof typeof SOLL]; melde(x?.wert === soll, `${n}: gelesen ${String(x?.wert ?? 'nichts')}, richtig ${soll}${x ? ` (Seite ${x.seite}, ${x.quelle})` : ''}`); }
  const funde = (await dokumente(p.db, p.id)).flatMap((d) => d.funde);
  melde(funde.some((x) => /sonderumlage/i.test(x.text + x.zitat)), 'Sonderumlage im Protokoll gemeldet');
  const gelesen = Object.keys(SOLL);
  // Den Rest trägt der Test ein. Offene Abweichungen entscheidet er wie du: zugunsten des bekannten Werts.
  await p.setze(Object.fromEntries(Object.entries(WERTE).filter(([n]) => !gelesen.includes(n) || !f[n as keyof typeof SOLL])));
  for (const id of ['lesen', 'zweitlesen', 'council', 'pruefung_t2']) {
    const s = await p.s(id);
    // Ein begründeter Mangel des Prüfers ist kein Fehler, sondern seine Aufgabe.
    const einwand = id === 'pruefung_t2' && /^Der (Prüfer|Überwacher)/.test(s.grund ?? '');
    melde(s.status === 'fertig' || einwand, `${id}: ${s.karte ?? s.grund}`);
  }
  const [k] = await p.db.query<{ n: number; ein: number; aus: number; neu: number }>(`SELECT count(*)::int n, coalesce(sum(token_ein),0)::int ein, coalesce(sum(token_aus),0)::int aus, count(*) FILTER (WHERE versuch > 1)::int neu FROM paket`);
  zeilen.push(`${k!.n} KI-Aufrufe, davon ${k!.neu} Wiederholungen; ${k!.ein} Token gelesen, ${k!.aus} geschrieben`);
  await p.db.schliessen();
  return { zeilen, ok };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ki = kiAusUmgebung();
  if (!ki) { console.error('ANTHROPIC_API_KEY fehlt in .env'); process.exit(1); }
  console.log('Probelauf mit erfundenen Unterlagen, dauert einige Minuten und kostet etwas API-Guthaben …');
  const { zeilen, ok } = await probe(ki);
  console.log(zeilen.join('\n'));
  process.exit(ok ? 0 : 1);
}
