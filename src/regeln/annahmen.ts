/**
 * Startwerte aus dem Fix-&-Flip-Leitfaden (LF) und den Entscheidungen vom 27.12.2026.
 * Alles hier ist eine Annahme, bis echte Werte da sind. Ändern: hier, ein Wert, eine Stelle.
 */
export const ANNAHMEN = {
  /** Mindestmarge vom Verkaufspreis, vor Steuern (LF 10). */
  marge: 0.18,
  margeProblem: 0.25,
  /** Unter diesem Wert: rot und Sofortmeldung (LF 17). Dazwischen: gelb. */
  margeRot: 0.12,
  /** Puffer auf die Sanierung (LF 10). */
  puffer: 0.15,
  pufferProblem: 0.2,
  grunderwerbsteuer: 0.035, // Bayern
  notarGrundbuch: 0.02,
  grundschuld: 0.003,
  /** Makler bis 3,57 % plus Fotos und Staging. */
  verkaufskosten: 0.045,
  /** Zins und Beleihung, bis die Bank etwas zusagt. */
  zins: 6.5,
  beleihung: 70,
  /** Tilgung für die Rechnung Plan B. */
  tilgung: 2,
  haltedauer: 9,
  /** Strom, Heizung, Versicherung im Leerstand je Monat. */
  leerstand: 150,
  vorlaufkosten: 3000,
  /** Sanierung nur für das Erstgebot, wie im Vorfilter der Pipeline: je m² mit Elektrik, dazu Bad und Küche. */
  sanierungProQm: 290,
  badKueche: 22_000,
  /** Sicherheitsabschlag auf den Verkaufspreis beim Erstgebot. */
  abschlagErstgebot: 0.05,
  /** Grobe Steuer in der GmbH; ersetzt keinen Steuerberater. */
  steuer: 0.3,
  /** Mindestens so viel Gewinn je Euro Sanierung (LF 10). */
  sicherheitsabstand: 0.5,
  /** Frist für Antworten auf Unterlagen-Anfragen. */
  antwortTage: 5,
  mietpreisbremse: ['München', 'Ingolstadt', 'Rosenheim', 'Freising', 'Garching b. München'],
} as const;
