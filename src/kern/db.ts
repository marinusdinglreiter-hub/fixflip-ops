/** Datenbank: mit DATABASE_URL ein Postgres-Server, sonst PGlite (Postgres in einem Ordner, ohne Installation). */
import { mkdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { SCHEMA } from './schema.ts';

export type Zeile = Record<string, unknown>;
export interface Db {
  query<T = Zeile>(sql: string, werte?: unknown[]): Promise<T[]>;
  /** Alles oder nichts. */
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  schliessen(): Promise<void>;
}

type Frager = { query(sql: string, werte?: unknown[]): Promise<{ rows: unknown[] }> };
const innen = (q: Frager): Db => {
  const db: Db = {
    query: async <T>(sql: string, werte: unknown[] = []) => (await q.query(sql, werte)).rows as T[],
    tx: (fn) => fn(db), // schon in einer Transaktion
    schliessen: async () => {},
  };
  return db;
};

export async function oeffneDb(ort: { url?: string; ordner?: string } = {}): Promise<Db> {
  let db: Db;
  if (ort.url) {
    const pool = new pg.Pool({ connectionString: ort.url });
    db = {
      ...innen(pool),
      tx: async (fn) => {
        const c = await pool.connect();
        try {
          await c.query('BEGIN');
          const r = await fn(innen(c));
          await c.query('COMMIT');
          return r;
        } catch (e) {
          await c.query('ROLLBACK');
          throw e;
        } finally {
          c.release();
        }
      },
      schliessen: () => pool.end(),
    };
  } else {
    if (ort.ordner) mkdirSync(ort.ordner, { recursive: true });
    const lite = ort.ordner ? new PGlite(ort.ordner) : new PGlite();
    await lite.waitReady;
    db = {
      ...innen(lite as unknown as Frager),
      tx: (fn) => lite.transaction((t) => fn(innen(t as unknown as Frager))) as Promise<Awaited<ReturnType<typeof fn>>>,
      schliessen: () => lite.close(),
    };
  }
  for (const befehl of SCHEMA) await db.query(befehl);
  return db;
}
