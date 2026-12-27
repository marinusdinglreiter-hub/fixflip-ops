/** Fahrplan Ankauf: von T1 (Projekt angelegt) bis zur Beurkundung. */
import { ANNAHMEN as A } from '../regeln/annahmen.ts';
import { feld, FELDNAMEN, type FeldName } from '../regeln/felder.ts';
import { ampelMarge, faelle, hoechstgebotEigenkapital, hoechstgebotMarge, marktwert, planB, rechne, type Eingabe, type Vergleichspreis } from '../regeln/rechner.ts';
import { dokumente } from '../kern/dokumente.ts';
import { liste, offeneLesungen, zahl, type Fakten } from '../kern/fakten.ts';
import { pruefeFahrplan, type Ergebnis, type Fahrplan, type Kontext } from '../kern/motor.ts';
import { entwurf, versand } from '../kern/projekt.ts';
import { anfrageText } from './anschreiben.ts';
import { liesDokumente, zweitlesung } from '../ki/leser.ts';
import { council } from '../ki/council.ts';
import { pruefung } from '../ki/pruefer.ts';

const eur = (n: number) => `${Math.round(n).toLocaleString('de-DE')} €`;
const pct = (n: number) => `${(n * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %`;
const fertig = (karte: string, daten: unknown): Ergebnis => ({ art: 'fertig', karte, daten });
const wartet = (grund: string, bis?: Date): Ergebnis => ({ art: 'wartet', grund, bis });
const marinus = (grund: string): Ergebnis => ({ art: 'marinus', grund });
const pflicht = (tor: 'T2' | 'T3') => FELDNAMEN.filter((n) => feld(n)!.tor === tor);
/** Fehlt oder ist nur angenommen; „ungeprüft“ zählt als fehlend. */
const fehlt = (k: Kontext, n: FeldName) => {
  const x = k.f[n];
  return (!x || x.art === 'annahme' || (typeof x.wert === 'string' && /^\s*(ungepr(ü|ue)ft|unbekannt|\?)/i.test(x.wert))) && !k.risiko(`feld:${n}`);
};
const vomVertrag = (n: string) => feld(n)?.gruppe === 'Kaufvertrag';
const problem = (f: Fakten) => f.problemobjekt?.wert === true;

/** Rechenwerte aus den Fakten. Was fehlt, kommt aus den Annahmen und wird benannt. */
export function eingabe(f: Fakten, verkaufspreis: number): { e: Omit<Eingabe, 'kaufpreis'>; annahmen: string[] } {
  const annahmen: string[] = [];
  const oder = (n: FeldName, ersatz: number) => {
    const w = zahl(f, n);
    if (w === null) annahmen.push(`${feld(n)!.titel}: ${ersatz.toLocaleString('de-DE')} ${feld(n)!.einheit ?? ''}`.trim());
    return w ?? ersatz;
  };
  return {
    annahmen,
    e: {
      verkaufspreis,
      sanierung: liste<{ betrag: number | null }>(f, 'sanierung').reduce((s, x) => s + (x.betrag ?? 0), 0),
      puffer: problem(f) ? A.pufferProblem : A.puffer,
      marge: problem(f) ? A.margeProblem : A.marge,
      grunderwerbsteuer: A.grunderwerbsteuer, notarGrundbuch: A.notarGrundbuch, grundschuld: A.grundschuld, verkaufskosten: A.verkaufskosten,
      makler: oder('maklerprovision', 3.57) / 100,
      zins: oder('zins', A.zins) / 100,
      beleihung: oder('beleihung', A.beleihung) / 100,
      monate: oder('haltedauer', A.haltedauer) + oder('weg_wartezeit', 0),
      halteProMonat: oder('hausgeld', 300) + A.leerstand,
      fix: oder('vorlaufkosten', A.vorlaufkosten) + (zahl(f, 'sonderumlage_anteil') ?? 0),
    },
  };
}

const FACHKUNDE: Record<string, string> = {
  tragend: 'Statiker, Beschluss der Gemeinschaft, eventuell Bauamt',
  wand: 'prüfen, ob tragend; Gemeinschaftsordnung lesen',
  leitung: 'Beschluss der Gemeinschaft, sobald Steigleitungen betroffen sind',
  fenster: 'Gemeinschaftseigentum: Beschluss nötig',
  boden: 'Trittschall und Gemeinschaftsordnung prüfen',
  oberflaeche: 'keine Zustimmung nötig',
};

export const ANKAUF: Fahrplan = {
  name: 'ankauf',
  version: 1,
  schritte: [
    {
      id: 'schnell', titel: 'Schnelles Erstgebot', wer: 'Code', wartetAuf: [],
      felder: ['wohnflaeche', 'markt_schaetzung', 'kaufpreis', 'problemobjekt', 'maklerprovision', 'hausgeld', 'weg_wartezeit', 'zins', 'beleihung', 'haltedauer', 'vorlaufkosten', 'sonderumlage_anteil', 'sanierung'],
      lauf: async (k) => {
        const qm = zahl(k.f, 'wohnflaeche'), m2 = zahl(k.f, 'markt_schaetzung');
        if (!qm || !m2) return wartet('Wohnfläche und schneller Schätzwert (€/m² saniert) eintragen');
        const { e, annahmen } = eingabe(k.f, qm * m2 * (1 - A.abschlagErstgebot));
        if (e.sanierung === 0) {
          e.sanierung = qm * A.sanierungProQm;
          annahmen.push(`Sanierung: ${A.sanierungProQm} €/m²`);
        }
        const bis = hoechstgebotMarge(e), preis = zahl(k.f, 'kaufpreis');
        return fertig(`Unverbindlich bis ${eur(bis)}${preis ? ` (Angebot: ${eur(preis)})` : ''}. Nur eine Orientierung vor der Prüfung, bindend ist erst der Notarvertrag.`, { bis, annahmen });
      },
    },
    {
      id: 'anfordern', titel: 'Unterlagen anfordern', wer: 'Du', wartetAuf: [], vonHand: true,
      extra: async (k) => (await versand(k.db, k.projekt.id)).some((v) => v.zweck === 'unterlagen' && v.status === 'gesendet'),
      lauf: async (k) => {
        const v = (await versand(k.db, k.projekt.id)).filter((x) => x.zweck === 'unterlagen');
        if (v.some((x) => x.status === 'gesendet')) return fertig('Unterlagen angefordert.', { angefordert: true });
        if (!v.length) await entwurf(k.db, k.projekt.id, 'unterlagen', `Unterlagen zu ${k.projekt.titel}`, anfrageText(k.projekt.titel, null));
        return wartet('Der Entwurf liegt bereit. Du schickst ihn ab.');
      },
    },
    {
      id: 'ablegen', titel: 'Eingang zuordnen', wer: 'Code', wartetAuf: ['anfordern'],
      extra: async (k) => (await dokumente(k.db, k.projekt.id)).filter((d) => d.art !== 'kaufvertrag').map((d) => [d.id, d.art]),
      lauf: async (k) => {
        const d = (await dokumente(k.db, k.projekt.id)).filter((x) => x.art !== 'kaufvertrag');
        const frist = (await versand(k.db, k.projekt.id)).findLast((v) => v.frist)?.frist ?? undefined;
        if (!d.length) return wartet(frist && frist < k.jetzt ? 'Keine Antwort in der Frist: nachfassen, am besten anrufen' : 'Noch keine Unterlagen abgelegt', frist);
        const offen = d.filter((x) => !x.art);
        if (offen.length) return marinus(`Art auswählen für: ${offen.map((x) => x.name).join(', ')}`);
        return fertig(`${d.length} Dokumente zugeordnet.`, { dokumente: d.map((x) => [x.id, x.art]) });
      },
    },
    {
      id: 'lesen', titel: 'Dokumente lesen', wer: 'KI', wartetAuf: ['ablegen'],
      extra: async (k) => (await dokumente(k.db, k.projekt.id)).filter((d) => d.art !== 'kaufvertrag').map((d) => [d.id, d.art, d.gelesen, d.ki_freigabe]),
      lauf: (k) => liesDokumente(k, (d) => d.art !== 'kaufvertrag'),
    },
    {
      id: 'zweitlesen', titel: 'Wichtige Werte zweitlesen', wer: 'KI', wartetAuf: ['lesen'],
      extra: async (k) => (await offeneLesungen(k.db, k.projekt.id)).filter((f) => !vomVertrag(f.feld)).map((f) => [f.id, f.status]),
      lauf: (k) => zweitlesung(k, (n) => !vomVertrag(n)),
    },
    {
      id: 'luecken', titel: 'Lücken prüfen', wer: 'Code', wartetAuf: ['zweitlesen'], felder: pflicht('T2'),
      extra: async (k) => (await versand(k.db, k.projekt.id)).map((v) => [v.id, v.status]),
      lauf: async (k) => {
        const offen = pflicht('T2').filter((n) => fehlt(k, n));
        const datum = k.f.grundbuch_datum?.wert;
        if (typeof datum === 'string' && k.jetzt.getTime() - Date.parse(datum) > 92 * 864e5 && !k.risiko('grundbuch_alt')) return marinus('Der Grundbuchauszug ist älter als drei Monate. Neuen anfordern oder als Risiko annehmen.');
        if (!offen.length) return fertig('Alle Pflichtangaben für T2 liegen vor oder sind bewusst akzeptiert.', { vollstaendig: true });
        const runden = (await versand(k.db, k.projekt.id)).filter((v) => v.zweck === 'unterlagen' && v.status === 'gesendet').length;
        const titel = offen.map((n) => feld(n)!.titel);
        if (runden >= 3) return marinus(`Drei Anfragen ohne vollständige Antwort. Bitte anrufen. Es fehlen: ${titel.join(', ')}`);
        await entwurf(k.db, k.projekt.id, 'unterlagen', `Noch offene Punkte zu ${k.projekt.titel}`, anfrageText(k.projekt.titel, titel));
        return wartet(`Es fehlen ${offen.length}: ${titel.join(', ')}`);
      },
    },
    {
      id: 'standort', titel: 'Standort und Recht', wer: 'Code', wartetAuf: [], felder: ['stadt', 'adresse', 'milieuschutz', 'baulasten', 'denkmalschutz'],
      lauf: async (k) => {
        const offen = (['stadt', 'adresse', 'milieuschutz', 'baulasten', 'denkmalschutz'] as const).filter((n) => fehlt(k, n));
        if (offen.length) return wartet(`Noch ungeprüft: ${offen.map((n) => feld(n)!.titel).join(', ')}`);
        const stadt = String(k.f.stadt?.wert ?? '');
        const bremse = A.mietpreisbremse.some((s) => s.toLowerCase() === stadt.toLowerCase());
        return fertig(`${stadt}: Mietpreisbremse ${bremse ? 'ja' : 'nicht hinterlegt, bitte prüfen'}. Milieuschutz: ${String(k.f.milieuschutz?.wert ?? 'Risiko akzeptiert')}.`, { bremse, denkmal: k.f.denkmalschutz?.wert ?? null });
      },
    },
    {
      id: 'umbau', titel: 'Umbau und Sanierungsposten', wer: 'Du', wartetAuf: [], felder: ['massnahmen', 'sanierung'],
      lauf: async (k) => {
        if (!k.f.massnahmen || !liste(k.f, 'sanierung').length) return wartet('Geplante Eingriffe und Sanierungsposten eintragen');
        const ohne = liste<{ gewerk: string | null; betrag: number | null }>(k.f, 'sanierung').filter((s) => !s.gewerk || !s.betrag);
        if (ohne.length) return marinus('Ein Sanierungsposten hat keinen Namen oder keinen Betrag');
        const s = liste<{ betrag: number }>(k.f, 'sanierung').reduce((x, p) => x + p.betrag, 0);
        return fertig(`${liste(k.f, 'massnahmen').length} Eingriffe, Sanierung ${eur(s)} ohne Puffer.`, { summe: s });
      },
    },
    {
      id: 'marktwert', titel: 'Marktwert belegen', wer: 'Code', wartetAuf: [], felder: ['vergleichspreise', 'maklerwerte', 'wohnflaeche'],
      lauf: async (k) => {
        const qm = zahl(k.f, 'wohnflaeche');
        if (!qm) return wartet('Wohnfläche fehlt');
        const m = marktwert(liste<Vergleichspreis>(k.f, 'vergleichspreise'), liste<{ eur_qm: number }>(k.f, 'maklerwerte'));
        if (!m.ok) return wartet(m.grund);
        return fertig(`${m.eurQm.toLocaleString('de-DE')} €/m² (Spanne ${m.von.toLocaleString('de-DE')} bis ${m.bis.toLocaleString('de-DE')}), zusammen ${eur(m.eurQm * qm)}.${m.zuHoch ? ' Die Makler liegen deutlich darunter, deshalb zählt ihr Wert.' : ''}`, { ...m, verkaufspreis: Math.round(m.eurQm * qm) });
      },
    },
    {
      id: 'genehmigungen', titel: 'Genehmigungen und Schadstoffe', wer: 'Code', wartetAuf: ['umbau'], felder: ['massnahmen', 'baujahr', 'schadstoffprobe', 'weg_wartezeit'],
      lauf: async (k) => {
        const m = liste<{ was: string | null; art: string | null }>(k.f, 'massnahmen');
        const unklar = m.filter((x) => !x.art || !Object.hasOwn(FACHKUNDE, x.art));
        if (unklar.length) return marinus(`Art des Eingriffs unklar: ${unklar.map((x) => x.was ?? '?').join(', ')} (erlaubt: ${Object.keys(FACHKUNDE).join(', ')})`);
        const bau = zahl(k.f, 'baujahr');
        if (bau === null) return wartet('Baujahr fehlt');
        // Stichtag ist der Baubeginn 31.10.1993. Beim Baujahr 1994 kann der Baubeginn noch davor liegen.
        const eingriff = m.some((x) => x.art !== 'oberflaeche');
        const asbest = bau <= 1995 && eingriff && !k.f.schadstoffprobe;
        const beschluss = m.some((x) => ['tragend', 'leitung', 'fenster'].includes(x.art!));
        if (beschluss && zahl(k.f, 'weg_wartezeit') === null) return wartet('Ein WEG-Beschluss ist nötig: Wartezeit bis zur nächsten Versammlung eintragen. Sie zählt zur Haltedauer.');
        return fertig(`${beschluss ? 'WEG-Beschluss nötig. ' : ''}${asbest ? 'Asbestverdacht: Probe vor dem ersten Eingriff.' : 'Kein offener Schadstoffverdacht nach Baujahr.'}`, { asbest, beschluss, liste: m.map((x) => ({ was: x.was, folge: FACHKUNDE[x.art!] })) });
      },
    },
    {
      id: 'besichtigung', titel: 'Besichtigung', wer: 'Du', wartetAuf: ['umbau'], felder: ['besichtigung'],
      lauf: async (k) => {
        if (!k.f.besichtigung && !k.risiko('besichtigung')) return wartet('Du bist vor Ort. Danach Ergebnis eintragen.');
        return fertig(k.f.besichtigung ? 'Besichtigt, Ergebnis eingetragen.' : 'Ohne Besichtigung, bewusst akzeptiert.', { besichtigt: !!k.f.besichtigung });
      },
    },
    {
      id: 'angebote', titel: 'Vorab-Angebote', wer: 'Du', wartetAuf: ['umbau'], felder: ['sanierung', 'angebote'],
      lauf: async (k) => {
        const n = (s: string | null) => (s ?? '').trim().toLowerCase();
        const gross = liste<{ gewerk: string; gross: boolean | null; betrag: number }>(k.f, 'sanierung').filter((s) => s.gross);
        const ang = liste<{ gewerk: string; firma: string | null; betrag: number | null }>(k.f, 'angebote').filter((a) => a.betrag);
        const zuWenig = gross.filter((g) => new Set(ang.filter((a) => n(a.gewerk) === n(g.gewerk)).map((a) => n(a.firma))).size < 2);
        if (zuWenig.length && !k.risiko('angebote')) return wartet(`Zwei Angebote verschiedener Firmen fehlen noch für: ${zuWenig.map((g) => g.gewerk).join(', ')}`);
        // Ist das günstigste Angebot teurer als geplant, wäre die Rechnung zu optimistisch.
        const zuTief = gross.filter((g) => { const b = ang.filter((a) => n(a.gewerk) === n(g.gewerk)).map((a) => a.betrag!); return b.length > 0 && Math.min(...b) > g.betrag; });
        if (zuTief.length) return marinus(`Alle Angebote liegen über deinem Ansatz: ${zuTief.map((g) => g.gewerk).join(', ')}. Bitte den Sanierungsposten anpassen.`);
        return fertig(gross.length ? `${gross.length} Großgewerke mit Angeboten belegt.` : 'Keine Großgewerke geplant.', { belegt: zuWenig.length === 0 });
      },
    },
    {
      id: 'bank', titel: 'Finanzierung klären', wer: 'Du', wartetAuf: [], felder: ['zins', 'beleihung', 'eigenkapital'],
      lauf: async (k) => {
        const offen = (['zins', 'beleihung', 'eigenkapital'] as const).filter((n) => zahl(k.f, n) === null || k.f[n]!.art === 'annahme');
        return offen.length ? wartet(`Mit der Bank klären: ${offen.map((n) => feld(n)!.titel).join(', ')}`) : fertig(`${zahl(k.f, 'zins')} % Zins, ${zahl(k.f, 'beleihung')} % Beleihung.`, { geklaert: true });
      },
    },
    {
      id: 'rechnen', titel: 'Wirtschaftlichkeit', wer: 'Code', wartetAuf: ['luecken', 'umbau', 'marktwert', 'genehmigungen', 'besichtigung', 'angebote', 'bank'],
      felder: ['kaufpreis', 'problemobjekt', 'maklerprovision', 'zins', 'beleihung', 'haltedauer', 'weg_wartezeit', 'hausgeld', 'hausgeld_nicht_umlage', 'vorlaufkosten', 'sonderumlage_anteil', 'sanierung', 'eigenkapital', 'miete_plan_b'],
      lauf: async (k) => {
        const preis = zahl(k.f, 'kaufpreis')!;
        if (!preis) return wartet('Kaufpreis fehlt');
        const { e, annahmen } = eingabe(k.f, k.von('marktwert').verkaufspreis);
        const nachMarge = hoechstgebotMarge(e), nachEk = hoechstgebotEigenkapital(e, zahl(k.f, 'eigenkapital')!);
        const hoechstgebot = Math.min(nachMarge, nachEk);
        const zumPreis = rechne({ ...e, kaufpreis: preis }), zumGebot = rechne({ ...e, kaufpreis: Math.min(hoechstgebot, preis) });
        const miete = zahl(k.f, 'miete_plan_b');
        const b = miete === null ? null : planB(Math.min(hoechstgebot, preis), e.beleihung, zahl(k.f, 'zins')!, miete, zahl(k.f, 'hausgeld_nicht_umlage') ?? 0);
        const ampel = ampelMarge(zumPreis.marge, e.marge);
        return fertig(
          `Höchstgebot ${eur(hoechstgebot)} (${nachEk < nachMarge ? 'begrenzt durch dein Eigenkapital' : `für ${pct(e.marge)} Marge`}). Zum Angebotspreis ${eur(preis)}: Gewinn ${eur(zumPreis.gewinn)} vor Steuern, Marge ${pct(zumPreis.marge)}, Eigenkapital ${eur(zumPreis.eigenkapital)}.`,
          { hoechstgebot, nachMarge, nachEk, preis, ampel, ziel: e.marge, zumPreis, zumGebot, planB: b, annahmen, eingabe: e, faelle: faelle({ ...e, kaufpreis: Math.min(hoechstgebot, preis) }).map((x) => ({ name: x.name, gewinn: x.rechnung.gewinn, marge: x.rechnung.marge })) },
        );
      },
    },
    {
      id: 'ko', titel: 'K.-o.-Regeln', wer: 'Code', wartetAuf: ['rechnen', 'standort', 'angebote', 'marktwert'], felder: ['vermietet'],
      lauf: async (k) => {
        const r = k.von('rechnen');
        const pruefen: [string, string, boolean][] = [
          ['ko:preis', `Kein sinnvolles Gebot möglich: Das Höchstgebot liegt mehr als 25 % unter dem Angebotspreis`, r.hoechstgebot < r.preis * 0.75],
          ['ko:abstand', `Zu enger Abstand: Gewinn unter ${pct(A.sicherheitsabstand)} der Sanierungskosten`, r.zumGebot.sicherheitsabstand < A.sicherheitsabstand],
          ['ko:planb', r.planB ? `Plan B trägt nicht: Miete ${eur(r.planB.frei)} gegen Rate ${eur(r.planB.rate)}` : 'Plan B fehlt: zulässige Kaltmiete eintragen', !r.planB?.traegt],
          ['ko:verlust', 'Im schlechten Fall machst du Verlust', r.faelle[2].gewinn < 0],
          ['ko:denkmal', 'Denkmalschutz', k.von('standort').denkmal === true],
          ['ko:vermietet', 'Vermietet: leer verkaufen geht erst nach Ende des Mietverhältnisses', k.f.vermietet?.wert === true],
        ];
        const offen = pruefen.filter(([id, , verletzt]) => verletzt && !k.risiko(id));
        if (offen.length) return marinus(`Nicht bestanden, Absage empfohlen: ${offen.map(([, t]) => t).join('; ')}`);
        return fertig('Alle K.-o.-Regeln bestanden oder bewusst akzeptiert.', { akzeptiert: pruefen.filter(([, , v]) => v).map(([, t]) => t) });
      },
    },
    { id: 'council', titel: 'AI Council', wer: 'KI', wartetAuf: ['ko', 'rechnen', 'standort', 'genehmigungen', 'marktwert'], vonHand: true, felder: FELDNAMEN.filter((n) => feld(n)!.gruppe !== 'Kaufvertrag'), lauf: council },
    {
      id: 'pruefung_t2', titel: 'Prüfung vor T2', wer: 'KI', wartetAuf: ['council', 'rechnen', 'marktwert', 'ko', 'genehmigungen'], vonHand: true, felder: pflicht('T2'),
      lauf: (k) => pruefung(k, 'T2', ['council', 'rechnen', 'marktwert', 'ko', 'genehmigungen'], pflicht('T2')),
    },
    {
      id: 'T2', titel: 'Tor T2: Bieten? Bis zu welchem Preis?', wer: 'Tor', wartetAuf: ['pruefung_t2', 'rechnen'],
      torRegel: (e, von) => {
        if (!e.betrag || e.betrag <= 0) return 'Bitte deinen Höchstpreis eintragen';
        const h = von('rechnen').hoechstgebot as number;
        return e.betrag > h && (e.notiz ?? '').trim().length < 10 ? `Das liegt über dem berechneten Höchstgebot von ${eur(h)}. Bitte begründen.` : null;
      },
    },
    {
      id: 'angebot', titel: 'Angebot und Verhandlung', wer: 'Du', wartetAuf: ['T2'], vonHand: true,
      lauf: async (k) => wartet(`Du verhandelst. Deine Grenze: ${eur(k.von('T2').betrag)}. Diese Zahl nie nach außen geben.`),
    },
    {
      id: 'zusage', titel: 'Finanzierungszusage', wer: 'Du', wartetAuf: ['T2'], felder: ['finanzierungszusage'],
      lauf: async (k) => (k.f.finanzierungszusage?.wert === true ? fertig('Schriftliche Zusage liegt vor.', { zusage: true }) : wartet('Ohne schriftliche Zusage kein Notartermin')),
    },
    {
      id: 'vertrag_lesen', titel: 'Vertragsentwurf lesen', wer: 'KI', wartetAuf: ['T2'],
      extra: async (k) => [(await dokumente(k.db, k.projekt.id)).filter((d) => d.art === 'kaufvertrag').map((d) => [d.id, d.gelesen, d.ki_freigabe]), (await offeneLesungen(k.db, k.projekt.id)).filter((f) => vomVertrag(f.feld)).map((f) => [f.id, f.status])],
      lauf: async (k) => {
        if (!(await dokumente(k.db, k.projekt.id)).some((d) => d.art === 'kaufvertrag')) return wartet('Vertragsentwurf ablegen');
        const r = await liesDokumente(k, (d) => d.art === 'kaufvertrag');
        if (r.art !== 'fertig') return r;
        const z = await zweitlesung(k, vomVertrag);
        return z.art === 'fertig' ? r : z;
      },
    },
    {
      id: 'vertrag', titel: 'Kaufvertrag prüfen', wer: 'Code', wartetAuf: ['vertrag_lesen', 'T2', 'angebot'], felder: pflicht('T3').filter((n) => n !== 'finanzierungszusage'),
      lauf: async (k) => {
        const offen = pflicht('T3').filter((n) => n !== 'finanzierungszusage' && (fehlt(k, n) || (feld(n)!.typ === 'ja' && k.f[n]?.wert !== true && !k.risiko(`feld:${n}`))));
        if (offen.length) return wartet(`Offen: ${offen.map((n) => feld(n)!.titel).join(', ')}`);
        const preis = zahl(k.f, 'vertrag_preis'), grenze = k.von('T2').betrag as number;
        if (preis !== null && preis > grenze) return marinus(`Der Vertrag nennt ${eur(preis)}, freigegeben hast du ${eur(grenze)}`);
        return fertig(`Entwurf vollständig geprüft${preis ? `, Preis ${eur(preis)} innerhalb deiner Grenze` : ''}.`, { preis });
      },
    },
    {
      id: 'pruefung_t3', titel: 'Prüfung vor T3', wer: 'KI', wartetAuf: ['zusage', 'vertrag'], vonHand: true, felder: pflicht('T3'),
      lauf: (k) => pruefung(k, 'T3', ['zusage', 'vertrag'], pflicht('T3')),
    },
    { id: 'T3', titel: 'Tor T3: Zum Notar?', wer: 'Tor', wartetAuf: ['pruefung_t3'] },
    {
      id: 'uebergabe', titel: 'Übergabe an Umbau und Geld', wer: 'Code', wartetAuf: ['T3'],
      lauf: async (k) => {
        await k.db.query(`UPDATE projekt SET status = 'gekauft' WHERE id = $1`, [k.projekt.id]);
        return fertig('Ankauf abgeschlossen. Die Fahrpläne Umbau und Geld sind noch nicht gebaut.', { abgeschlossen: true });
      },
    },
  ],
};
pruefeFahrplan(ANKAUF);
