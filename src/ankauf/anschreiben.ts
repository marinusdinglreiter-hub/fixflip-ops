/** Anfrage-Text aus Bausteinen. Nennt nie einen Preis, keine Mängel und nichts über die Finanzierung. */
const STANDARD = [
  'Grundbuchauszug (höchstens drei Monate alt)', 'Teilungserklärung mit Gemeinschaftsordnung und Aufteilungsplan',
  'Protokolle der letzten drei bis fünf Eigentümerversammlungen', 'Wirtschaftsplan, letzte Jahresabrechnung und Stand der Rücklage',
  'Energieausweis', 'Grundriss mit Maßen und Wohnflächenberechnung', 'Mietvertrag, falls vermietet',
];
export function anfrageText(titel: string, offen: string[] | null, absender = process.env.ABSENDER_NAME?.trim() || '[Dein Name]'): string {
  return [
    'Guten Tag,', '',
    offen ? `vielen Dank für die Unterlagen zu „${titel}“. Für unsere Prüfung fehlen noch diese Angaben:` : `ich interessiere mich für „${titel}“ und möchte die Wohnung zügig prüfen. Könnten Sie mir bitte diese Unterlagen schicken?`,
    '', ...(offen ?? STANDARD).map((x) => `- ${x}`), '',
    'Gern melde ich mich nach der Durchsicht für einen Besichtigungstermin.', '', 'Freundliche Grüße', absender,
  ].join('\n');
}
