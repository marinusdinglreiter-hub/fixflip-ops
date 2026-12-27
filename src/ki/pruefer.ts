/** Prüfung vor einem Tor: erst der Prüfer (L6) mit frischem Blick, dann der Überwacher (L2) am Ziel des Projekts. */
import { z } from 'zod';
import type { Ergebnis, Kontext } from '../kern/motor.ts';
import type { FeldName } from '../regeln/felder.ts';
import { DreimalGescheitert, fuehreAus } from './auftrag.ts';
import { baueAkte, falscheBelege } from './akte.ts';

const LISTE = {
  T2: {
    flaeche: 'Wohnfläche ist belegt und passt zu Preis und Zimmerzahl',
    lasten: 'Lasten im Grundbuch und Sonderumlagen sind berücksichtigt, in der Rechnung oder als offenes Risiko',
    marktwert: 'Der Verkaufspreis beruht auf beurkundeten Preisen vergleichbarer Wohnungen',
    sanierung: 'Die Sanierungsposten decken die geplanten Eingriffe und die Befunde der Besichtigung ab',
    zeit: 'Haltedauer enthält Genehmigung und WEG-Beschluss',
    auffaellig: 'Jede schwere Auffälligkeit aus den Dokumenten ist in Rechnung oder Council behandelt',
    council: 'Empfehlung und Höchstpreis des Councils passen zu Rechnung und Belegen',
  },
  T3: {
    preis: 'Der Preis im Entwurf liegt innerhalb der Freigabe',
    faelligkeit: 'Die Fälligkeit hängt an Vormerkung und Lastenfreistellung',
    uebergabe: 'Übergabe, Räumung und Schlüssel sind mit Datum geregelt',
    umlagen: 'Rückstände und Sonderumlagen sind dem Verkäufer zugeordnet oder bewusst übernommen',
    finanzierung: 'Die Finanzierung ist schriftlich zugesagt',
  },
};
const Pruefung = z.object({ punkte: z.array(z.object({ id: z.string(), ergebnis: z.enum(['erfuellt', 'mangel']), belege: z.array(z.string()), text: z.string() })) });
const Blick = z.object({ urteil: z.enum(['weiter', 'nacharbeiten', 'an_marinus']), grund: z.string() });

export async function pruefung(k: Kontext, tor: 'T2' | 'T3', schritte: string[], felder: FeldName[]): Promise<Ergebnis> {
  if (!k.ki) return { art: 'wartet', grund: 'Keine KI eingerichtet. Prüfliste selbst durchgehen und abhaken.' };
  const punkte = LISTE[tor], ids = Object.keys(punkte);
  const mehr: FeldName[] = tor === 'T2' ? ['vergleichspreise', 'maklerwerte', 'sanierung', 'angebote', 'massnahmen', 'besichtigung', 'weg_wartezeit', 'haltedauer'] : [];
  // Der Prüfer sieht Ergebnis und Quellen, nicht die Begründung des Verfassers.
  const akte = await baueAkte(k, [...new Set([...felder, ...mehr])], schritte);
  const v = tor === 'T2' ? k.von('council') : null;
  const fakten = v?.vorsitz ? `${akte.text}\n\nErgebnis des Councils: ${v.vorsitz.empfehlung}, Höchstpreis ${v.vorsitz.hoechstpreis} Euro` : akte.text;
  try {
    const { daten } = await fuehreAus(k, {
      rolle: 'pruefer', schema: Pruefung, fakten,
      anweisung: `Du prüfst mit frischem Blick, bevor ein Mensch entscheidet. Gehe jeden Punkt der Liste einzeln durch. "erfuellt" nur, wenn du es mit Nummern aus der Akte belegen kannst. Sonst "mangel" mit einem Satz, was fehlt oder nicht passt. Ein allgemeines "sieht gut aus" ist ungültig. Du änderst nichts selbst.`,
      auftrag: `Prüfliste:\n${ids.map((i) => `- ${i}: ${punkte[i as never]}`).join('\n')}`,
      pruefe: (a) => [
        ...ids.filter((i) => a.punkte.filter((p) => p.id === i).length !== 1).map((i) => `Punkt ${i} muss genau einmal vorkommen`),
        ...a.punkte.filter((p) => !ids.includes(p.id)).map((p) => `Punkt ${p.id} steht nicht auf der Liste`),
        ...a.punkte.filter((p) => p.ergebnis === 'erfuellt').flatMap((p) => falscheBelege(p.id, p.belege, akte)),
        ...a.punkte.filter((p) => p.ergebnis === 'mangel' && !p.text.trim()).map((p) => `Mangel ${p.id} ohne Erklärung`),
      ],
    });
    const maengel = daten.punkte.filter((p) => p.ergebnis === 'mangel' && !k.risiko(`pruefung:${tor}:${p.id}`));
    if (maengel.length) return { art: 'marinus', grund: `Der Prüfer hat Mängel: ${maengel.map((m) => `${m.id}: ${m.text}`).join(' · ')}` };
    const karten = await k.db.query<{ id: string; karte: string }>(`SELECT id, karte FROM schritt WHERE projekt_id = $1 AND status = 'fertig' AND karte IS NOT NULL ORDER BY geaendert`, [k.projekt.id]);
    const { daten: blick } = await fuehreAus(k, {
      rolle: 'ueberwacher', schema: Blick, fakten: karten.map((c) => `${c.id}: ${c.karte}`).join('\n'),
      anweisung: `Du überwachst ein Projekt. Du liest nur die kurzen Karten und vergleichst sie mit dem Ziel: Wohnung kaufen, sanieren, leer verkaufen, mit der geplanten Marge. Fragen: Passt alles zum Ziel? Widersprechen sich zwei Karten? Laufen Zeit oder Kosten weg? Fehlt etwas, wofür es keine Regel gibt? Du führst nichts selbst aus. "weiter" nur ohne offene Frage.`,
      auftrag: `Beurteile alle Karten vor Tor ${tor}.`,
      pruefe: (b) => (b.urteil !== 'weiter' && !b.grund.trim() ? ['Grund fehlt'] : []),
    });
    if (blick.urteil !== 'weiter') return { art: 'marinus', grund: `Der Überwacher sagt „${blick.urteil === 'nacharbeiten' ? 'nacharbeiten' : 'an dich'}“: ${blick.grund}` };
    return { art: 'fertig', daten: { punkte: daten.punkte }, karte: `Alle ${ids.length} Prüfpunkte belegt, der Überwacher hat keine Einwände.` };
  } catch (e) {
    if (e instanceof DreimalGescheitert) return { art: 'marinus', grund: e.message };
    throw e;
  }
}
