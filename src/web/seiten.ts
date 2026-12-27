/** Oberfläche: schlichte Seiten ohne Framework. Jeder Text aus Daten läuft durch h`` und ist damit maskiert. */
import type { Db } from '../kern/db.ts';
import { dokumente } from '../kern/dokumente.ts';
import { fakten, offeneLesungen } from '../kern/fakten.ts';
import { stand, type Fahrplan, type Projekt, type SchrittStand } from '../kern/motor.ts';
import { versand } from '../kern/projekt.ts';
import { DOKUMENTARTEN, feld, FELDER, FELDNAMEN, type Feld } from '../regeln/felder.ts';

class Html { readonly s: string; constructor(s: string) { this.s = s; } }
const mask = (x: unknown): string =>
  x instanceof Html ? x.s : Array.isArray(x) ? x.map(mask).join('') : x === null || x === undefined || x === false ? '' : String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const h = (t: TemplateStringsArray, ...w: unknown[]) => new Html(t.reduce((s, x, i) => s + mask(w[i - 1]) + x));
const eur = (n: number) => `${Math.round(n).toLocaleString('de-DE')} €`;
const pct = (n: number) => `${(n * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %`;
const tag = (d: Date | string) => new Date(d).toLocaleDateString('de-DE');

const STIL = `:root{color-scheme:light dark;--bg:light-dark(#f7f7f5,#191a1c);--fl:light-dark(#fff,#232528);--r:light-dark(#d9d9d3,#3b3e43);--t:light-dark(#1d2226,#ececec);--l:light-dark(#5c646c,#a9b0b7);--a:light-dark(#1f5fbf,#8ab4ff);--g:light-dark(#1f7a45,#6fd49a);--o:light-dark(#8a5a00,#f0bd5b);--x:light-dark(#b3261e,#ff9d94)}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--t);font:16px/1.5 system-ui,sans-serif}main{max-width:1000px;margin:0 auto;padding:24px 16px 80px}h1{font-size:26px;margin:0 0 4px}h2{font-size:19px;margin:36px 0 10px}h3{font-size:16px;margin:20px 0 6px}a{color:var(--a)}
.k{background:var(--fl);border:1px solid var(--r);border-radius:10px;padding:14px 16px;margin:10px 0}.l{color:var(--l);font-size:14px}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:7px 8px;border-bottom:1px solid var(--r);vertical-align:top}th{font-size:14px;color:var(--l);font-weight:500}.w{overflow-x:auto}
input,select,textarea,button{font:inherit;color:inherit;background:var(--fl);border:1px solid var(--r);border-radius:7px;padding:7px 9px;max-width:100%}textarea{width:100%;min-height:80px}button{cursor:pointer;background:var(--a);color:light-dark(#fff,#10131a);border:0;padding:8px 14px}button.n{background:none;color:var(--t);border:1px solid var(--r)}form.z{display:flex;gap:8px;flex-wrap:wrap;align-items:end}label{display:block;font-size:14px;color:var(--l)}pre{white-space:pre-wrap;font:inherit;margin:8px 0}
.fertig,.gruen{color:var(--g)}.marinus,.rot{color:var(--x)}.bereit,.gelb{color:var(--o)}.wartet,.offen{color:var(--l)}.zahl{text-align:right;font-variant-numeric:tabular-nums}summary{cursor:pointer}`;
export const seite = (titel: string, inhalt: Html) => `<!doctype html>${h`<html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titel}</title><style>${new Html(STIL)}</style><main>${inhalt}</main></html>`.s}`;

const STATUS: Record<SchrittStand['status'], string> = { fertig: 'fertig', wartet: 'wartet', marinus: 'braucht dich', bereit: 'deine Entscheidung', offen: 'noch nicht dran' };

export async function startseite(db: Db, plan: Fahrplan, ki: boolean): Promise<string> {
  const projekte = await db.query<Projekt>(`SELECT * FROM projekt ORDER BY status = 'aktiv' DESC, id DESC`);
  const [lauf] = await db.query<{ zuletzt: Date; fehler: string | null }>(`SELECT * FROM lauf WHERE id = 'herzschlag'`);
  const dran = [];
  for (const p of projekte.filter((x) => x.status === 'aktiv'))
    for (const s of plan.schritte) {
      const z = (await stand(db, p.id)).get(s.id);
      if (z && (z.status === 'marinus' || z.status === 'bereit')) dran.push(h`<li><a href="/p/${p.kuerzel}#s-${s.id}">${p.kuerzel}: ${s.titel}</a><br><span class="l">${z.grund}</span></li>`);
    }
  return seite('Fix & Flip', h`<h1>Fix & Flip</h1><p class="l">${ki ? 'KI eingerichtet' : 'Ohne KI: Dokumente liest du selbst'} · letzter Kontrolllauf ${lauf ? new Date(lauf.zuletzt).toLocaleString('de-DE') : 'noch keiner'}${lauf?.fehler ? h` · <b class="rot">Fehler: ${lauf.fehler}</b>` : ''}</p>
<h2>Braucht dich</h2>${dran.length ? h`<ul class="k" style="padding-left:34px">${dran}</ul>` : h`<p class="k">Nichts offen.</p>`}
<h2>Projekte</h2>${projekte.length ? h`<div class="k w"><table><tr><th>Kürzel<th>Titel<th>Status<th>Seit</tr>${projekte.map((p) => h`<tr><td><a href="/p/${p.kuerzel}">${p.kuerzel}</a><td>${p.titel}<td>${p.status}<td>${tag(p.erstellt)}</tr>`)}</table></div>` : h`<p class="k">Noch kein Projekt.</p>`}
<h2>Neues Projekt (Tor T1)</h2><form class="k z" method="post" action="/neu"><label>Kürzel<input name="kuerzel" required placeholder="LIN12" size="8"></label><label>Titel<input name="titel" required placeholder="Lindenstr. 12, Ingolstadt" size="34"></label><label>Stadt<input name="stadt" size="14"></label><label>Kaufpreis €<input name="kaufpreis" size="10"></label><label>Wohnfläche m²<input name="wohnflaeche" size="7"></label><label>Schätzwert saniert €/m²<input name="markt_schaetzung" size="8"></label><button>Weiterverfolgen</button></form>`);
}

const zeigeWert = (d: Feld, w: unknown): unknown =>
  w === true ? 'ja' : w === false ? 'nein'
  : Array.isArray(w) ? h`<table><tr>${(d.spalten ?? []).map((s) => h`<th>${s.titel}`)}</tr>${(w as Record<string, unknown>[]).map((z) => h`<tr>${(d.spalten ?? []).map((s) => h`<td>${zeigeWert({ ...d, typ: 'text' }, z[s.name])}`)}</tr>`)}</table>`
  : typeof w === 'number' ? `${d.titel === 'Baujahr' ? w : w.toLocaleString('de-DE')}${d.einheit ? ` ${d.einheit}` : ''}` : w;

function eingabe(p: string, name: string, d: Feld, wert: unknown): Html {
  if (d.typ === 'liste') {
    // Eine leere Liste ist auch eine Antwort („keine Eingriffe“).
    const da = Array.isArray(wert) ? wert.length : 0;
    return h`<form class="z" method="post" action="/p/${p}/liste"><input type="hidden" name="feld" value="${name}">${(d.spalten ?? []).map((s) => h`<label>${s.titel}${s.typ === 'ja' ? h`<select name="${s.name}"><option value="">–</option><option>ja</option><option>nein</option></select>` : h`<input name="${s.name}" size="${s.typ === 'zahl' ? 9 : 16}">`}</label>`)}<button>Zeile dazu</button>${da ? h`<button class="n" name="weg" value="1" formnovalidate>Letzte Zeile weg</button>` : h`<button class="n" name="leer" value="1" formnovalidate>Keine</button>`}</form>`;
  }
  return h`<form class="z" method="post" action="/p/${p}/fakt"><input type="hidden" name="feld" value="${name}">${d.typ === 'ja' ? h`<select name="wert" aria-label="${d.titel}"><option>ja</option><option>nein</option></select>` : h`<input name="wert" required aria-label="${d.titel}" ${d.typ === 'datum' ? new Html('type="date"') : new Html(`size="${d.typ === 'zahl' ? 10 : 34}"`)}>`}<input name="quelle" placeholder="Quelle" aria-label="Quelle" size="14"><button class="n">Speichern</button></form>`;
}

function rechnung(r: any): Html {
  return h`<h2>Rechnung</h2><div class="k"><p>Höchstgebot <b>${eur(r.hoechstgebot)}</b> · nach Marge ${eur(r.nachMarge)} · nach Eigenkapital ${eur(r.nachEk)}</p>
<p>Zum Angebotspreis ${eur(r.preis)}: <b class="${r.ampel}">${pct(r.zumPreis.marge)} Marge</b> (Ziel ${pct(r.ziel)}), Gewinn ${eur(r.zumPreis.gewinn)} vor Steuern, grob ${eur(r.zumPreis.gewinnNachSteuern)} nach Steuern in einer GmbH.</p>
<div class="w"><table><tr><th>Fall (Kaufpreis ${eur(Math.min(r.hoechstgebot, r.preis))})<th class="zahl">Gewinn<th class="zahl">Marge</tr>${r.faelle.map((f: any) => h`<tr><td>${f.name}<td class="zahl">${eur(f.gewinn)}<td class="zahl">${pct(f.marge)}</tr>`)}</table></div>
<details><summary>Kostenposten zum Angebotspreis</summary><table>${Object.entries(r.zumPreis.posten).map(([k, v]) => h`<tr><td>${k}<td class="zahl">${eur(v as number)}</tr>`)}</table></details>
<p class="l">${r.planB ? `Plan B: frei ${eur(r.planB.frei)} im Monat gegen Rate ${eur(r.planB.rate)}` : 'Plan B noch ohne zulässige Miete'}.${r.annahmen.length ? ` Noch angenommen: ${r.annahmen.join('; ')}.` : ''}</p></div>`;
}

export async function projektseite(db: Db, plan: Fahrplan, p: Projekt, arbeitet: boolean, ki: boolean): Promise<string> {
  const [s, f, docs, lesungen, post] = await Promise.all([stand(db, p.id), fakten(db, p.id), dokumente(db, p.id), offeneLesungen(db, p.id), versand(db, p.id)]);
  const u = `/p/${p.kuerzel}`, aktiv = p.status === 'aktiv';
  const risiken = await db.query<{ ziel: string; ja: boolean; notiz: string }>(`SELECT DISTINCT ON (ziel) ziel, ja, notiz FROM entscheidung WHERE projekt_id = $1 AND art = 'risiko' ORDER BY ziel, id DESC`, [p.id]);
  const rechnen = s.get('rechnen'), council = s.get('council');
  const aktion = (id: string, z: SchrittStand): unknown => {
    const def = plan.schritte.find((x) => x.id === id)!;
    if (!aktiv) return '';
    if (def.wer === 'Tor' && z.status === 'bereit')
      return h`<form class="z" method="post" action="${u}/tor"><input type="hidden" name="tor" value="${id}"><input type="hidden" name="gesehen" value="${z.eingabe_hash}">${id === 'T2' ? h`<label>Mein Höchstpreis €<input name="betrag" size="10"></label>` : ''}<label>Notiz<input name="notiz" size="30"></label><button name="ja" value="1">Freigeben</button><button class="n" name="ja" value="0">Absagen</button></form>`;
    return h`${def.vonHand && z.status !== 'fertig' && z.eingabe_hash ? h`<form class="z" method="post" action="${u}/hand"><input type="hidden" name="schritt" value="${id}"><input name="notiz" size="30" placeholder="Was hast du geprüft?" aria-label="Notiz"><button class="n">Von Hand erledigt</button></form>` : ''}${z.status === 'marinus' && def.wer === 'KI' && ki ? h`<form method="post" action="${u}/nochmal"><input type="hidden" name="schritt" value="${id}"><button class="n">Noch einmal versuchen</button></form>` : ''}`;
  };
  const RISIKEN: [string, string][] = [...FELDNAMEN.filter((n) => FELDER[n] && feld(n)!.tor && !f[n]).map((n): [string, string] => [`feld:${n}`, `Fehlt: ${feld(n)!.titel}`]), ['grundbuch_alt', 'Grundbuchauszug älter als drei Monate'], ['besichtigung', 'Ohne Besichtigung'], ['angebote', 'Ohne zwei Angebote je Großgewerk'], ['ko:preis', 'K.-o.: Angebotspreis weit über Höchstgebot'], ['ko:abstand', 'K.-o.: zu enger Abstand'], ['ko:planb', 'K.-o.: Plan B trägt nicht'], ['ko:verlust', 'K.-o.: Verlust im schlechten Fall'], ['ko:denkmal', 'K.-o.: Denkmalschutz'], ['ko:vermietet', 'K.-o.: vermietet']];
  const gruppen = Map.groupBy(FELDNAMEN, (n) => feld(n)!.gruppe);
  return seite(`${p.kuerzel} · ${p.titel}`, h`<p><a href="/">← Alle Projekte</a></p><h1>${p.kuerzel} · ${p.titel}</h1><p class="l">Status: ${p.status}${arbeitet ? ' · arbeitet gerade, Seite später neu laden' : ''}</p>
${lesungen.length ? h`<h2>Zwei Lesungen, bitte am Original entscheiden</h2>${[...Map.groupBy(lesungen, (x) => x.feld)].map(([n, l]) => h`<div class="k"><b>${feld(n)?.titel ?? n}</b>${l.map((x) => h`<form method="post" action="${u}/lesung"><input type="hidden" name="id" value="${x.id}"><p>${zeigeWert(feld(n)!, x.wert)} <span class="l">Seite ${x.seite}: „${x.zitat}“ ${x.quelle}</span> <a href="${u}/dokument/${x.dokument_id}#page=${x.seite}" target="_blank">Original öffnen</a> <button class="n">Das stimmt</button></p></form>`)}${f[n as never] ? h`<form method="post" action="${u}/behalten"><input type="hidden" name="feld" value="${n}"><button class="n">Bisherigen Wert behalten: ${zeigeWert(feld(n)!, (f as any)[n].wert)}</button></form>` : ''}</div>`)}` : ''}
<h2>Fahrplan Ankauf</h2><div class="k w"><table><tr><th>Schritt<th>Wer<th>Stand</tr>${plan.schritte.map((d) => { const z = s.get(d.id); return h`<tr id="s-${d.id}"><td>${d.titel}<td>${d.wer}<td><b class="${z?.status ?? 'offen'}">${z ? STATUS[z.status] : 'noch nicht dran'}</b><br>${z?.karte ?? z?.grund}${z ? aktion(d.id, z) : ''}</tr>`; })}</table></div>
${rechnen?.status === 'fertig' ? rechnung(rechnen.ergebnis) : ''}
${council?.ergebnis?.vorsitz ? h`<h2>AI Council</h2><div class="k"><p><b>${council.ergebnis.vorsitz.empfehlung}</b>, bis ${eur(council.ergebnis.vorsitz.hoechstpreis)}. ${council.ergebnis.vorsitz.begruendung}</p><p>Was den Ausschlag geben würde: ${council.ergebnis.vorsitz.ausschlag}</p>${council.ergebnis.vorsitz.widersprueche.length ? h`<p>Widersprüche: ${council.ergebnis.vorsitz.widersprueche.join('; ')}</p>` : ''}${council.ergebnis.stimmen.map((x: any) => h`<details><summary>${x.rolle}: größtes Risiko ${eur(x.risiko_euro)}</summary><p>${x.groesstes_risiko}</p><ul>${x.pro.map((y: any) => h`<li>Pro: ${y.aussage} <span class="l">${y.belege.join(', ')}</span></li>`)}${x.contra.map((y: any) => h`<li>Contra: ${y.aussage} <span class="l">${y.belege.join(', ')}</span></li>`)}</ul></details>`)}</div>` : ''}
<h2>Dokumente</h2><div class="k"><form class="z" id="hoch"><input type="file" accept="application/pdf" multiple aria-label="PDF-Dateien"><button>Ablegen</button></form>${docs.map((d) => h`<h3><a href="${u}/dokument/${d.id}" target="_blank">${d.name}</a></h3><form class="z" method="post" action="${u}/dokument"><input type="hidden" name="id" value="${d.id}"><select name="art" aria-label="Art"><option value="">Art wählen</option>${Object.entries(DOKUMENTARTEN).map(([k, t]) => h`<option value="${k}" ${new Html(d.art === k ? 'selected' : '')}>${t}</option>`)}</select><button class="n" name="was" value="art">Art speichern</button>${d.gelesen ? h`<span class="l">gelesen: ${d.gelesen}</span>` : h`<button class="n" name="was" value="hand">Selbst gelesen</button>${ki && !d.ki_freigabe ? h`<button class="n" name="was" value="ki">Für die KI freigeben</button>` : ''}`}<span class="l">${d.anzahl} Seiten</span></form>${d.funde.length ? h`<ul>${d.funde.map((x) => h`<li><b class="${x.schwere === 'hoch' ? 'rot' : ''}">${x.schwere}</b>: ${x.text} <span class="l">Seite ${x.seite}: „${x.zitat}“</span></li>`)}</ul>` : ''}`)}${ki ? h`<p class="l">Freigeben heißt: Das Dokument geht samt Namen und Beträgen an die KI-Schnittstelle von Anthropic. Prüfe vorher, ob du das darfst.</p>` : ''}</div>
<h2>Nachrichten</h2>${post.length ? post.map((v) => h`<details class="k"><summary>${v.betreff} <span class="l">(${v.status}${v.frist ? `, Frist ${tag(v.frist)}` : ''})</span></summary><pre>${v.text}</pre>${v.status === 'entwurf' ? h`<form method="post" action="${u}/gesendet"><input type="hidden" name="id" value="${v.id}"><button>Habe ich abgeschickt</button></form>` : ''}</details>`) : h`<p class="k">Keine Entwürfe.</p>`}
<h2>Angaben</h2>${[...gruppen].map(([g, namen]) => h`<details class="k" ${new Html(namen.some((n) => feld(n)!.tor === 'T2' && !f[n]) ? 'open' : '')}><summary><b>${g}</b></summary>${namen.map((n) => { const d = feld(n)!, x = f[n]; return h`<h3>${d.titel}${d.tor ? h` <span class="l">Pflicht vor ${d.tor}</span>` : ''}</h3>${x ? h`<div>${zeigeWert(d, x.wert)} <span class="l">${x.art === 'beleg' ? `Dokument, Seite ${x.seite}: „${x.zitat}“` : x.quelle}</span></div>` : ''}${d.hinweis ? h`<p class="l">${d.hinweis}</p>` : ''}${aktiv ? eingabe(p.kuerzel, n, d, x?.wert) : ''}`; })}</details>`)}
<h2>Risiken bewusst annehmen</h2><div class="k">${risiken.filter((r) => r.ja).map((r) => h`<form class="z" method="post" action="${u}/risiko"><input type="hidden" name="ziel" value="${r.ziel}"><input type="hidden" name="ja" value="0"><span>${RISIKEN.find(([i]) => i === r.ziel)?.[1] ?? r.ziel}: „${r.notiz}“</span><button class="n">Zurücknehmen</button></form>`)}${aktiv ? h`<form class="z" method="post" action="${u}/risiko"><input type="hidden" name="ja" value="1"><select name="ziel" aria-label="Risiko">${RISIKEN.map(([i, t]) => h`<option value="${i}">${t}</option>`)}</select><input name="notiz" required size="30" placeholder="Warum ist das vertretbar?" aria-label="Begründung"><button class="n">Annehmen</button></form>` : ''}</div>
<script>document.getElementById('hoch').onsubmit=async e=>{e.preventDefault();for(const f of e.target.elements[0].files){const r=await fetch('${u}/ablage?name='+encodeURIComponent(f.name),{method:'POST',body:f,headers:{'content-type':'application/pdf'}});if(!r.ok){alert(await r.text());return}}location.reload()}</script>`);
}
