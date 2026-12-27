/** Tabellen. Fakten, Entscheidungen und Pakete werden nie überschrieben, nur ergänzt. */
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS projekt (
    id serial PRIMARY KEY, kuerzel text UNIQUE NOT NULL, titel text NOT NULL,
    status text NOT NULL DEFAULT 'aktiv', fahrplan text NOT NULL DEFAULT 'ankauf', vorlage int NOT NULL,
    quelle text UNIQUE, erstellt timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS schritt (
    projekt_id int NOT NULL REFERENCES projekt, id text NOT NULL, status text NOT NULL DEFAULT 'offen',
    eingabe_hash text, ergebnis jsonb, karte text, grund text, versuche int NOT NULL DEFAULT 0,
    naechste_pruefung timestamptz, geaendert timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (projekt_id, id))`,
  `CREATE TABLE IF NOT EXISTS dokument (
    id serial PRIMARY KEY, projekt_id int NOT NULL REFERENCES projekt, name text NOT NULL, art text,
    inhalt bytea NOT NULL, pruefsumme text NOT NULL, seiten jsonb NOT NULL, ki_freigabe boolean NOT NULL DEFAULT false,
    gelesen text, funde jsonb NOT NULL DEFAULT '[]', erstellt timestamptz NOT NULL DEFAULT now(), UNIQUE (projekt_id, pruefsumme))`,
  `CREATE TABLE IF NOT EXISTS fakt (
    id serial PRIMARY KEY, projekt_id int NOT NULL REFERENCES projekt, feld text NOT NULL, wert jsonb NOT NULL,
    art text NOT NULL, quelle text, dokument_id int REFERENCES dokument, seite int, zitat text, modell text,
    status text NOT NULL DEFAULT 'gueltig', erstellt timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS fakt_feld ON fakt (projekt_id, feld, id)`,
  `CREATE TABLE IF NOT EXISTS entscheidung (
    id serial PRIMARY KEY, projekt_id int NOT NULL REFERENCES projekt, art text NOT NULL, ziel text NOT NULL,
    ja boolean NOT NULL, notiz text, betrag numeric, eingabe_hash text, erstellt timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS versand (
    id serial PRIMARY KEY, projekt_id int NOT NULL REFERENCES projekt, zweck text NOT NULL, betreff text NOT NULL, text text NOT NULL,
    status text NOT NULL DEFAULT 'entwurf', frist timestamptz, erstellt timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS paket (
    id serial PRIMARY KEY, projekt_id int NOT NULL REFERENCES projekt, rolle text NOT NULL, versuch int NOT NULL,
    modell text NOT NULL, inhalt jsonb NOT NULL, tokens int, antwort jsonb, maengel jsonb, token_ein int, token_aus int,
    erstellt timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS lauf (id text PRIMARY KEY, zuletzt timestamptz NOT NULL, fehler text)`,
];
