/** Alle Angaben, die das System kennt. Aus dieser Liste entstehen Eingabemasken, Pflichtlisten und die Fragen an die Leser. */
export type Dokumentart = 'expose' | 'grundbuch' | 'teilungserklaerung' | 'protokoll' | 'wirtschaftsplan' | 'energieausweis' | 'mietvertrag' | 'kaufvertrag' | 'sonstiges';
export const DOKUMENTARTEN: Record<Dokumentart, string> = {
  expose: 'Exposé', grundbuch: 'Grundbuchauszug', teilungserklaerung: 'Teilungserklärung', protokoll: 'Versammlungsprotokoll',
  wirtschaftsplan: 'Wirtschaftsplan / Abrechnung', energieausweis: 'Energieausweis', mietvertrag: 'Mietvertrag', kaufvertrag: 'Kaufvertragsentwurf', sonstiges: 'Sonstiges',
};

export interface Spalte { name: string; titel: string; typ: 'zahl' | 'text' | 'ja' | 'datum' }
export interface Feld {
  titel: string;
  typ: 'zahl' | 'text' | 'ja' | 'datum' | 'liste';
  gruppe: 'Objekt' | 'Eigentum und WEG' | 'Recht und Lage' | 'Geld' | 'Verkäufer' | 'Kaufvertrag';
  einheit?: string;
  /** Geht in Rechnung oder Vertrag ein: wird zweimal gelesen. */
  kritisch?: true;
  /** Plausible Spanne. */
  von?: number;
  bis?: number;
  /** In diesen Dokumenten suchen die Leser. */
  in?: Dokumentart[];
  /** Muss vor diesem Tor da sein. */
  tor?: 'T2' | 'T3';
  spalten?: Spalte[];
  hinweis?: string;
}

const f = <T extends Record<string, Feld>>(x: T) => x;
export const FELDER = f({
  // Objekt
  adresse: { titel: 'Adresse', typ: 'text', gruppe: 'Objekt', in: ['expose', 'grundbuch', 'energieausweis'], tor: 'T2' },
  stadt: { titel: 'Stadt', typ: 'text', gruppe: 'Objekt', tor: 'T2' },
  kaufpreis: { titel: 'Kaufpreis laut Angebot', typ: 'zahl', einheit: '€', gruppe: 'Objekt', von: 10_000, bis: 5_000_000, in: ['expose'], tor: 'T2' },
  wohnflaeche: { titel: 'Wohnfläche', typ: 'zahl', einheit: 'm²', gruppe: 'Objekt', kritisch: true, von: 10, bis: 500, in: ['expose', 'teilungserklaerung', 'energieausweis'], tor: 'T2' },
  zimmer: { titel: 'Zimmer', typ: 'zahl', gruppe: 'Objekt', von: 1, bis: 15, in: ['expose'], tor: 'T2' },
  baujahr: { titel: 'Baujahr', typ: 'zahl', gruppe: 'Objekt', von: 1500, bis: 2100, in: ['expose', 'energieausweis'], tor: 'T2' },
  problemobjekt: { titel: 'Problemimmobilie (Messie, Leerstand, nicht besichtigt)?', typ: 'ja', gruppe: 'Objekt' },
  energieausweis: { titel: 'Energiekennwert und Klasse', typ: 'text', gruppe: 'Objekt', in: ['energieausweis', 'expose'], tor: 'T2' },
  heizung: { titel: 'Heizung mit Baujahr', typ: 'text', gruppe: 'Objekt', in: ['energieausweis', 'expose', 'protokoll'], tor: 'T2' },
  elektrik: { titel: 'Zustand Elektrik', typ: 'text', gruppe: 'Objekt', in: ['expose'], tor: 'T2' },
  besichtigung: { titel: 'Ergebnis der Besichtigung', typ: 'text', gruppe: 'Objekt', hinweis: 'Was hast du gesehen? Mängel, Maße, offene Fragen.' },
  massnahmen: {
    titel: 'Geplante Eingriffe', typ: 'liste', gruppe: 'Objekt', hinweis: 'Je Eingriff eine Zeile. Art: wand, tragend, leitung, fenster, boden, oberflaeche.',
    spalten: [{ name: 'was', titel: 'Was', typ: 'text' }, { name: 'art', titel: 'Art', typ: 'text' }],
  },
  schadstoffprobe: { titel: 'Ergebnis der Schadstoffprobe', typ: 'text', gruppe: 'Objekt' },
  // Eigentum
  grundbuch_datum: { titel: 'Datum des Grundbuchauszugs', typ: 'datum', gruppe: 'Eigentum und WEG', in: ['grundbuch'], tor: 'T2' },
  abteilung_2: { titel: 'Lasten in Abteilung II', typ: 'text', gruppe: 'Eigentum und WEG', kritisch: true, in: ['grundbuch'], tor: 'T2', hinweis: 'Wohnrecht, Wegerecht, Vormerkung … oder „keine“' },
  abteilung_3: { titel: 'Grundschulden in Abteilung III', typ: 'text', gruppe: 'Eigentum und WEG', in: ['grundbuch'], tor: 'T2' },
  miteigentumsanteil: { titel: 'Miteigentumsanteil', typ: 'text', gruppe: 'Eigentum und WEG', kritisch: true, in: ['grundbuch', 'teilungserklaerung'], tor: 'T2' },
  gemeinschaftsordnung: { titel: 'Besondere Regeln der Gemeinschaftsordnung', typ: 'text', gruppe: 'Eigentum und WEG', in: ['teilungserklaerung'], tor: 'T2' },
  hausgeld: { titel: 'Hausgeld im Monat', typ: 'zahl', einheit: '€', gruppe: 'Eigentum und WEG', kritisch: true, von: 0, bis: 3000, in: ['expose', 'wirtschaftsplan'], tor: 'T2' },
  hausgeld_nicht_umlage: { titel: 'davon nicht auf Mieter umlagefähig', typ: 'zahl', einheit: '€', gruppe: 'Eigentum und WEG', kritisch: true, von: 0, bis: 2000, in: ['wirtschaftsplan'], tor: 'T2' },
  ruecklage: { titel: 'Erhaltungsrücklage der Gemeinschaft', typ: 'zahl', einheit: '€', gruppe: 'Eigentum und WEG', kritisch: true, von: 0, bis: 50_000_000, in: ['wirtschaftsplan', 'protokoll'], tor: 'T2' },
  sonderumlagen: { titel: 'Beschlossene oder geplante Sonderumlagen', typ: 'text', gruppe: 'Eigentum und WEG', kritisch: true, in: ['protokoll', 'wirtschaftsplan'], tor: 'T2', hinweis: 'Was, wann, wie viel – oder „keine“' },
  sonderumlage_anteil: { titel: 'Dein Anteil an offenen Sonderumlagen', typ: 'zahl', einheit: '€', gruppe: 'Eigentum und WEG', kritisch: true, von: 0, bis: 500_000, tor: 'T2' },
  verwalterzustimmung: { titel: 'Verwalter muss dem Verkauf zustimmen?', typ: 'ja', gruppe: 'Eigentum und WEG', in: ['teilungserklaerung', 'grundbuch'], tor: 'T2' },
  // Recht
  vermietet: { titel: 'Vermietet?', typ: 'ja', gruppe: 'Recht und Lage', in: ['expose', 'mietvertrag'], tor: 'T2' },
  milieuschutz: { titel: 'Milieuschutz oder Sanierungsgebiet', typ: 'text', gruppe: 'Recht und Lage', tor: 'T2', hinweis: 'ja / nein / ungeprüft, mit Quelle' },
  baulasten: { titel: 'Baulasten und Altlasten', typ: 'text', gruppe: 'Recht und Lage', tor: 'T2' },
  denkmalschutz: { titel: 'Denkmalschutz?', typ: 'ja', gruppe: 'Recht und Lage', in: ['expose', 'teilungserklaerung'], tor: 'T2' },
  weg_wartezeit: { titel: 'Zusätzliche Wartezeit auf WEG-Beschluss', typ: 'zahl', einheit: 'Monate', gruppe: 'Recht und Lage', von: 0, bis: 24, hinweis: '0, wenn kein Beschluss nötig ist. Sonst Zeit bis zur nächsten Versammlung.' },
  // Geld
  markt_schaetzung: { titel: 'Schneller Schätzwert saniert', typ: 'zahl', einheit: '€/m²', gruppe: 'Geld', von: 500, bis: 25_000, hinweis: 'Nur für das unverbindliche Erstgebot.' },
  vergleichspreise: {
    titel: 'Vergleichspreise sanierter Wohnungen', typ: 'liste', gruppe: 'Geld', hinweis: 'Mindestens drei beurkundete Preise, z. B. vom Gutachterausschuss.',
    spalten: [{ name: 'eur_qm', titel: '€/m²', typ: 'zahl' }, { name: 'abschlag', titel: 'Abschlag %', typ: 'zahl' }, { name: 'quelle', titel: 'Quelle, Datum', typ: 'text' }, { name: 'beurkundet', titel: 'Beurkundet', typ: 'ja' }],
  },
  maklerwerte: { titel: 'Maklereinschätzungen', typ: 'liste', gruppe: 'Geld', spalten: [{ name: 'eur_qm', titel: '€/m²', typ: 'zahl' }, { name: 'quelle', titel: 'Makler', typ: 'text' }] },
  sanierung: {
    titel: 'Sanierungsposten', typ: 'liste', gruppe: 'Geld', hinweis: 'Je Gewerk eine Zeile. Großgewerke brauchen vor T2 zwei Angebote.',
    spalten: [{ name: 'gewerk', titel: 'Gewerk', typ: 'text' }, { name: 'betrag', titel: 'Betrag €', typ: 'zahl' }, { name: 'gross', titel: 'Großgewerk', typ: 'ja' }],
  },
  angebote: { titel: 'Handwerkerangebote', typ: 'liste', gruppe: 'Geld', spalten: [{ name: 'gewerk', titel: 'Gewerk', typ: 'text' }, { name: 'firma', titel: 'Firma', typ: 'text' }, { name: 'betrag', titel: 'Betrag €', typ: 'zahl' }] },
  maklerprovision: { titel: 'Maklerprovision beim Kauf', typ: 'zahl', einheit: '%', gruppe: 'Geld', kritisch: true, von: 0, bis: 8, in: ['expose'], tor: 'T2' },
  zins: { titel: 'Zins laut Bank', typ: 'zahl', einheit: '%', gruppe: 'Geld', von: 0, bis: 20 },
  beleihung: { titel: 'Bank finanziert vom Kaufpreis', typ: 'zahl', einheit: '%', gruppe: 'Geld', von: 0, bis: 100 },
  eigenkapital: { titel: 'Dein Eigenkapital für dieses Projekt', typ: 'zahl', einheit: '€', gruppe: 'Geld', von: 0, bis: 10_000_000 },
  haltedauer: { titel: 'Haltedauer bis Verkauf', typ: 'zahl', einheit: 'Monate', gruppe: 'Geld', von: 1, bis: 48, hinweis: 'Leer = 9 Monate aus den Annahmen.' },
  vorlaufkosten: { titel: 'Vorlaufkosten (Gutachter, Auszüge, gescheiterte Ankäufe)', typ: 'zahl', einheit: '€', gruppe: 'Geld', von: 0, bis: 100_000 },
  miete_plan_b: { titel: 'Zulässige Kaltmiete im Monat (Plan B)', typ: 'zahl', einheit: '€', gruppe: 'Geld', von: 0, bis: 20_000, hinweis: 'Rechtlich zulässig, nicht die erhoffte Marktmiete.' },
  // Verkäufer
  verkaufsgrund: { titel: 'Verkaufsgrund und Zeitdruck', typ: 'text', gruppe: 'Verkäufer', in: ['expose'], tor: 'T2' },
  eigentuemer: { titel: 'Eigentümer oder Erben, Vollmachten', typ: 'text', gruppe: 'Verkäufer', in: ['grundbuch'], tor: 'T2' },
  // Kaufvertrag
  finanzierungszusage: { titel: 'Finanzierung schriftlich zugesagt?', typ: 'ja', gruppe: 'Kaufvertrag', tor: 'T3' },
  vertrag_preis: { titel: 'Kaufpreis im Vertragsentwurf', typ: 'zahl', einheit: '€', gruppe: 'Kaufvertrag', kritisch: true, von: 10_000, bis: 5_000_000, in: ['kaufvertrag'], tor: 'T3' },
  vertrag_faelligkeit: { titel: 'Voraussetzungen für die Fälligkeit', typ: 'text', gruppe: 'Kaufvertrag', in: ['kaufvertrag'], tor: 'T3' },
  vertrag_uebergabe: { titel: 'Übergabe, Räumung, Schlüssel', typ: 'text', gruppe: 'Kaufvertrag', in: ['kaufvertrag'], tor: 'T3' },
  vertrag_umlagen: { titel: 'Regelung zu Rückständen und Sonderumlagen', typ: 'text', gruppe: 'Kaufvertrag', in: ['kaufvertrag'], tor: 'T3' },
  vertrag_vollmacht: { titel: 'Vollmacht für Anträge ab Übergabe?', typ: 'ja', gruppe: 'Kaufvertrag', in: ['kaufvertrag'], tor: 'T3' },
  vertrag_fragen: { titel: 'Fragen mit Notar oder Anwalt geklärt?', typ: 'ja', gruppe: 'Kaufvertrag', tor: 'T3' },
  versicherung: { titel: 'Gebäude- und Bauherrenversicherung vorbereitet?', typ: 'ja', gruppe: 'Kaufvertrag', tor: 'T3' },
});
export type FeldName = keyof typeof FELDER;
export const feld = (name: string): Feld | undefined => (Object.hasOwn(FELDER, name) ? FELDER[name as FeldName] : undefined);
export const FELDNAMEN = Object.keys(FELDER) as FeldName[];

/** „1.250,50 €“, „1250.5“, „ja“ → Wert im richtigen Typ. Unklares wird nicht geraten, sondern abgelehnt. */
export function leseWert(typ: Spalte['typ'], roh: unknown): number | string | boolean | null {
  if (roh === null || roh === undefined) return null;
  if (typ === 'zahl') {
    if (typeof roh === 'number') return Number.isFinite(roh) ? roh : null;
    let t = String(roh).replace(/(€|eur|m²|m2|qm|%|monate?|\s|\u00a0)/gi, '').replace(/^\+/, '');
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replaceAll('.', '').replace(',', '.');
    else if (/^-?\d+,\d+$/.test(t)) t = t.replace(',', '.');
    return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
  }
  const t = String(roh).trim();
  if (t === '') return null;
  if (typ === 'ja') return typeof roh === 'boolean' ? roh : /^(ja|true|on|1)$/i.test(t) ? true : /^(nein|false|off|0)$/i.test(t) ? false : null;
  if (typ === 'datum') {
    const d = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t);
    const iso = d ? `${d[3]}-${d[2]!.padStart(2, '0')}-${d[1]!.padStart(2, '0')}` : t;
    return /^\d{4}-\d{2}-\d{2}$/.test(iso) && new Date(`${iso}T00:00:00Z`).toJSON()?.startsWith(iso) ? iso : null;
  }
  return t;
}

/** Warum ein Wert nicht angenommen wird; leer = in Ordnung. */
export function wertFehler(name: string, wert: unknown): string | null {
  const d = feld(name);
  if (!d) return `Unbekanntes Feld ${name}`;
  if (d.typ === 'liste') {
    if (!Array.isArray(wert)) return `${d.titel}: Liste erwartet`;
    for (const z of wert as Record<string, unknown>[])
      for (const s of d.spalten ?? []) {
        const v = z[s.name];
        if (v !== null && v !== undefined && leseWert(s.typ, v) === null) return `${d.titel}: „${String(v)}“ passt nicht zu ${s.titel}`;
        if (s.typ === 'zahl' && typeof v === 'number' && v < 0) return `${d.titel}: ${s.titel} darf nicht negativ sein`;
      }
    return null;
  }
  const v = leseWert(d.typ, wert);
  if (v === null) return `${d.titel}: „${String(wert)}“ ist kein gültiger Wert`;
  if (typeof v === 'number' && ((d.von !== undefined && v < d.von) || (d.bis !== undefined && v > d.bis)))
    return `${d.titel}: ${v} liegt außerhalb von ${d.von} bis ${d.bis}`;
  return null;
}
