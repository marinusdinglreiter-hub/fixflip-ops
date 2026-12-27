/** Wirtschaftlichkeit. Reine Rechnung ohne KI und ohne Datenbank. Alle Beträge in Euro, Prozentwerte als Anteil (0.18 = 18 %). */
import { ANNAHMEN as A } from './annahmen.ts';

export interface Eingabe {
  verkaufspreis: number;
  kaufpreis: number;
  sanierung: number;
  puffer: number;
  marge: number;
  grunderwerbsteuer: number;
  notarGrundbuch: number;
  makler: number;
  grundschuld: number;
  verkaufskosten: number;
  /** Jahreszins und Anteil des Kaufpreises, den die Bank zahlt. */
  zins: number;
  beleihung: number;
  monate: number;
  halteProMonat: number;
  /** Vorlaufkosten und Sonderumlagen. */
  fix: number;
}
export interface Rechnung {
  gewinn: number;
  marge: number;
  gewinnNachSteuern: number;
  eigenkapital: number;
  sicherheitsabstand: number;
  posten: Record<string, number>;
}

const rund = (n: number) => Math.round(n);

export function rechne(e: Eingabe): Rechnung {
  const darlehen = e.kaufpreis * e.beleihung;
  const posten = {
    Kaufpreis: e.kaufpreis,
    Grunderwerbsteuer: e.kaufpreis * e.grunderwerbsteuer,
    'Notar und Grundbuch': e.kaufpreis * e.notarGrundbuch,
    'Makler beim Kauf': e.kaufpreis * e.makler,
    Grundschuld: darlehen * e.grundschuld,
    Sanierung: e.sanierung,
    Puffer: e.sanierung * e.puffer,
    Zinsen: (darlehen * e.zins * e.monate) / 12,
    'Hausgeld und Leerstand': e.halteProMonat * e.monate,
    'Vorlauf und Umlagen': e.fix,
    Verkaufskosten: e.verkaufspreis * e.verkaufskosten,
  };
  const kosten = Object.values(posten).reduce((s, x) => s + x, 0);
  const gewinn = e.verkaufspreis - kosten;
  const bau = posten.Sanierung + posten.Puffer;
  return {
    gewinn: rund(gewinn),
    marge: e.verkaufspreis > 0 ? gewinn / e.verkaufspreis : 0,
    gewinnNachSteuern: rund(gewinn > 0 ? gewinn * (1 - A.steuer) : gewinn),
    // Verkaufskosten zahlst du aus dem Erlös, alles andere vorher.
    eigenkapital: rund(kosten - posten.Verkaufskosten - darlehen),
    sicherheitsabstand: bau > 0 ? gewinn / bau : gewinn > 0 ? 99 : 0,
    posten: Object.fromEntries(Object.entries(posten).map(([k, v]) => [k, rund(v)])),
  };
}

/** Kosten, die mit dem Kaufpreis wachsen, je Euro Kaufpreis. */
const jeEuro = (e: Omit<Eingabe, 'kaufpreis'>) =>
  1 + e.grunderwerbsteuer + e.notarGrundbuch + e.makler + e.beleihung * (e.grundschuld + (e.zins * e.monate) / 12);
const feste = (e: Omit<Eingabe, 'kaufpreis'>) => e.sanierung * (1 + e.puffer) + e.halteProMonat * e.monate + e.fix;
/** Auf volle Tausend abgerundet, nie negativ. */
const gebot = (n: number) => Math.max(0, Math.floor(n / 1000) * 1000);

/** Höchster Kaufpreis, bei dem die Mindestmarge noch bleibt. */
export const hoechstgebotMarge = (e: Omit<Eingabe, 'kaufpreis'>) =>
  gebot((e.verkaufspreis * (1 - e.verkaufskosten - e.marge) - feste(e)) / jeEuro(e));

/** Höchster Kaufpreis, für den das Eigenkapital reicht. */
export const hoechstgebotEigenkapital = (e: Omit<Eingabe, 'kaufpreis'>, eigenkapital: number) =>
  gebot((eigenkapital - feste(e)) / (jeEuro(e) - e.beleihung));

export interface Fall { name: string; rechnung: Rechnung }
/** Drei Fälle und drei Einzelwirkungen beim gleichen Kaufpreis. */
export function faelle(e: Eingabe): Fall[] {
  const mit = (name: string, a: Partial<Eingabe>): Fall => ({ name, rechnung: rechne({ ...e, ...a }) });
  return [
    mit('erwartet', {}),
    mit('vorsichtig (Verkauf −5 %, Kosten +10 %, +3 Monate)', { verkaufspreis: e.verkaufspreis * 0.95, sanierung: e.sanierung * 1.1, monate: e.monate + 3 }),
    mit('schlecht (Verkauf −10 %, Kosten +20 %, +6 Monate)', { verkaufspreis: e.verkaufspreis * 0.9, sanierung: e.sanierung * 1.2, monate: e.monate + 6 }),
    mit('nur +1 Monat', { monate: e.monate + 1 }),
    mit('nur +10 % Sanierung', { sanierung: e.sanierung * 1.1 }),
    mit('nur −5 % Verkaufspreis', { verkaufspreis: e.verkaufspreis * 0.95 }),
  ];
}

/** Trägt die zulässige Miete die Rate? Bezogen auf das Darlehen für den Kaufpreis. */
export function planB(kaufpreis: number, beleihung: number, zinsProzent: number, miete: number, nichtUmlage: number) {
  const rate = rund((kaufpreis * beleihung * (zinsProzent + A.tilgung)) / 100 / 12);
  const frei = rund(miete - nichtUmlage);
  return { rate, frei, traegt: frei >= rate };
}

export interface Vergleichspreis { eur_qm: number; abschlag?: number | null; quelle?: string | null; beurkundet?: boolean | null }
/** Vorsichtiger Marktwert je m²: unteres Drittel der Spanne, nur beurkundete Preise zählen. */
export function marktwert(preise: Vergleichspreis[], makler: { eur_qm: number }[] = []) {
  const werte = preise.filter((p) => p.beurkundet === true && p.eur_qm > 0).map((p) => p.eur_qm * (1 - (p.abschlag ?? 0) / 100));
  if (werte.length < 3) return { ok: false as const, grund: `Erst ${werte.length} von 3 beurkundeten Vergleichspreisen` };
  const min = Math.min(...werte), max = Math.max(...werte);
  const eurQm = Math.round(min + (max - min) / 3);
  const m = makler.map((x) => x.eur_qm).filter((x) => x > 0);
  const mittel = m.length ? m.reduce((s, x) => s + x, 0) / m.length : null;
  // Leitfaden: Liegen die Makler mehr als 8 % darunter, ist deine Zahl falsch.
  const zuHoch = mittel !== null && mittel < eurQm * 0.92;
  return { ok: true as const, eurQm: zuHoch ? Math.round(mittel) : eurQm, von: Math.round(min), bis: Math.round(max), belege: werte.length, makler: m.length, zuHoch };
}

export type Ampel = 'gruen' | 'gelb' | 'rot';
export const ampelMarge = (marge: number, ziel: number): Ampel => (marge < A.margeRot ? 'rot' : marge + 1e-9 < ziel ? 'gelb' : 'gruen');
