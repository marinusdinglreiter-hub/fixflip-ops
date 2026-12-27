/** AI Council: fünf Rollen unabhängig voneinander, danach ein Vorsitz. Entscheiden tust du. */
import { z } from 'zod';
import type { Ergebnis, Kontext } from '../kern/motor.ts';
import { feld, FELDNAMEN } from '../regeln/felder.ts';
import { DreimalGescheitert, fuehreAus, parallel } from './auftrag.ts';
import { baueAkte, falscheBelege } from './akte.ts';

export const ROLLEN = {
  Einkäufer: 'Du suchst die Chance: Wo liegt der Gewinn, was macht das Objekt besser als vergleichbare?',
  Bauleiter: 'Du fragst: Was wird teurer oder dauert länger als geplant? Technik, Schadstoffe, Gemeinschaftseigentum, Reihenfolge.',
  Bankprüfer: 'Du fragst: Hält die Rechnung im schlechten Fall, reicht das Eigenkapital, trägt Plan B die Rate?',
  Jurist: 'Du fragst: Welche Rechte Dritter, Beschlüsse, Haftungsrisiken oder Mietregeln können den Plan stoppen?',
  Endkäufer: 'Du bist der spätere Käufer der sanierten Wohnung: Würdest du den Zielpreis zahlen, und was stört dich?',
};
const Punkt = z.object({ aussage: z.string(), belege: z.array(z.string()) });
const Stimme = z.object({ pro: z.array(Punkt), contra: z.array(Punkt), groesstes_risiko: z.string(), risiko_euro: z.number(), risiko_belege: z.array(z.string()), fehlende_information: z.string() });
const Vorsitz = z.object({ empfehlung: z.enum(['bieten', 'nicht bieten', 'erst klären']), hoechstpreis: z.number(), begruendung: z.string(), widersprueche: z.array(z.string()), ausschlag: z.string(), belege: z.array(z.string()) });
export type CouncilSeite = { stimmen: ({ rolle: string } & z.infer<typeof Stimme>)[]; vorsitz: z.infer<typeof Vorsitz> };

export async function council(k: Kontext): Promise<Ergebnis> {
  if (!k.ki) return { art: 'wartet', grund: 'Keine KI eingerichtet. Du kannst Pro und Contra selbst abwägen und den Schritt abhaken.' };
  const akte = await baueAkte(k, FELDNAMEN.filter((n) => feld(n)!.gruppe !== 'Kaufvertrag'), ['rechnen', 'standort', 'genehmigungen', 'marktwert', 'ko']);
  const grenze = k.von('rechnen').hoechstgebot as number;
  try {
    const stimmen = await parallel(Object.entries(ROLLEN), async ([rolle, blick]) => {
      const { daten } = await fuehreAus(k, {
        rolle: 'council', fakten: akte.text, schema: Stimme,
        anweisung: `Du bist im Gremium für den Ankauf einer Wohnung zum Sanieren und Weiterverkaufen. Deine Rolle: ${rolle}. ${blick}
Nenne höchstens drei Pro und drei Contra aus deiner Sicht. Jede Aussage nennt in belege die Nummern aus der Akte, zum Beispiel F12 oder S-rechnen. Erfinde keine Zahlen: Beträge kommen aus der Akte. risiko_euro ist deine Schätzung des größten Risikos in Euro.`,
        auftrag: 'Beurteile die Akte aus deiner Rolle.',
        pruefe: (a) => [
          ...(a.pro.length > 3 || a.contra.length > 3 ? ['Höchstens drei Pro und drei Contra'] : []),
          ...(a.contra.length === 0 ? ['Mindestens ein Contra nennen'] : []),
          ...[...a.pro, ...a.contra].flatMap((p) => falscheBelege(p.aussage.slice(0, 40), p.belege, akte)),
          ...falscheBelege('Größtes Risiko', a.risiko_belege, akte),
          ...(a.risiko_euro < 0 ? ['risiko_euro darf nicht negativ sein'] : []),
        ],
      });
      return { rolle, ...daten };
    });
    const { daten: vorsitz } = await fuehreAus(k, {
      rolle: 'council', schema: Vorsitz, fakten: `${akte.text}\n\nStimmen:\n${JSON.stringify(stimmen)}`,
      anweisung: `Du führst den Vorsitz. Fasse die Stimmen zusammen, zeige Widersprüche offen und zähle keine Stimmen: Ein schweres, belegtes Contra wiegt mehr als vier Pro. Du suchst keine Einigkeit. Der Höchstpreis darf nie über dem berechneten Höchstgebot liegen, darunter schon. ausschlag nennt, was die Entscheidung kippen würde. begruendung hat höchstens 100 Wörter.`,
      auftrag: `Erstelle die Entscheidungsseite. Berechnetes Höchstgebot: ${grenze} Euro.`,
      pruefe: (v) => [
        ...(v.hoechstpreis > grenze || v.hoechstpreis < 0 ? [`Höchstpreis muss zwischen 0 und ${grenze} liegen`] : []),
        ...(v.begruendung.split(/\s+/).length > 100 ? ['Begründung länger als 100 Wörter'] : []),
        ...falscheBelege('Vorsitz', v.belege, akte),
      ],
    });
    const seite: CouncilSeite = { stimmen, vorsitz };
    return { art: 'fertig', daten: seite, karte: `Empfehlung: ${vorsitz.empfehlung}, bis ${vorsitz.hoechstpreis.toLocaleString('de-DE')} €. ${vorsitz.begruendung}` };
  } catch (e) {
    if (e instanceof DreimalGescheitert) return { art: 'marinus', grund: e.message };
    throw e;
  }
}
