/** Deal-Akte für Council und Prüfer: jede Angabe mit einer Nummer, auf die sich Aussagen beziehen müssen. */
import type { Kontext } from '../kern/motor.ts';
import { dokumente } from '../kern/dokumente.ts';
import { feld, type FeldName } from '../regeln/felder.ts';

export interface Akte { text: string; nummern: Set<string> }
/** Kontaktdaten und Kontonummern braucht hier niemand. */
export const schwaerze = (t: string) =>
  t.replace(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/g, '[IBAN]').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[E-Mail]').replace(/(?<![\d.,])(?:\+49|0)[\d ()/-]{7,}\d/g, '[Telefon]');

export async function baueAkte(k: Kontext, felder: FeldName[], schritte: string[]): Promise<Akte> {
  const nummern = new Set<string>(), z: string[] = ['Angaben:'];
  const rein = (nr: string, t: string) => { nummern.add(nr); z.push(`[${nr}] ${t}`); };
  for (const n of felder) {
    const f = k.f[n], d = feld(n)!;
    if (!f) { if (k.risiko(`feld:${n}`)) z.push(`(fehlt, bewusst akzeptiert) ${d.titel}`); continue; }
    rein(`F${f.id}`, `${d.titel}: ${typeof f.wert === 'object' ? JSON.stringify(f.wert) : String(f.wert)}${d.einheit ? ` ${d.einheit}` : ''} (${f.art === 'beleg' ? `Dokument ${f.dokument_id}, Seite ${f.seite}: „${f.zitat}“` : f.art === 'annahme' ? 'Annahme' : 'eigene Angabe'})`);
  }
  z.push('', 'Rechnungen und Regeln (Code):');
  for (const s of schritte) if (s !== 'council') rein(`S-${s}`, JSON.stringify(k.von(s)));
  z.push('', 'Auffälligkeiten aus den Dokumenten, wörtlich zitiert:');
  for (const d of await dokumente(k.db, k.projekt.id)) d.funde.forEach((x, i) => rein(`D${d.id}-${i + 1}`, `${x.schwere}: ${x.text} (${d.name}, Seite ${x.seite}: „${x.zitat}“)`));
  return { text: schwaerze(z.join('\n')), nummern };
}
/** Welche Belege es nicht gibt. */
export const falscheBelege = (wo: string, belege: string[], a: Akte) =>
  belege.length === 0 ? [`${wo}: ohne Beleg`] : belege.filter((b) => !a.nummern.has(b.replace(/^\[|\]$/g, ''))).map((b) => `${wo}: Beleg ${b} gibt es nicht`);
