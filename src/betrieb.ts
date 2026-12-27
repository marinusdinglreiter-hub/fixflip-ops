/** Betrieb: treibt Projekte an. Je Projekt läuft immer nur ein Durchgang, Weckrufe dazwischen werden nachgeholt. */
import type { Db } from './kern/db.ts';
import { fortschreiten, type Fahrplan } from './kern/motor.ts';
import type { Ki } from './ki/ki.ts';

export class Betrieb {
  readonly db: Db; readonly plan: Fahrplan; readonly ki: Ki | null;
  private laeuft = new Map<number, Promise<void>>();
  private nochmal = new Set<number>();
  constructor(db: Db, plan: Fahrplan, ki: Ki | null) { this.db = db; this.plan = plan; this.ki = ki; }

  /** Weckt ein Projekt. Wartet, bis es zur Ruhe kommt. */
  wecke(projekt: number): Promise<void> {
    const da = this.laeuft.get(projekt);
    if (da) { this.nochmal.add(projekt); return da; }
    const lauf = (async () => {
      do {
        this.nochmal.delete(projekt);
        await fortschreiten(this.db, this.plan, projekt, { ki: this.ki });
      } while (this.nochmal.has(projekt));
    })().finally(() => this.laeuft.delete(projekt));
    this.laeuft.set(projekt, lauf);
    return lauf;
  }
  arbeitet(projekt: number): boolean { return this.laeuft.has(projekt); }

  /** Heartbeat: sieht nach allen aktiven Projekten. Ruft selbst keine KI, nur fällige Schritte tun das. */
  async herzschlag(): Promise<void> {
    let fehler: string | null = null;
    for (const p of await this.db.query<{ id: number }>(`SELECT id FROM projekt WHERE status = 'aktiv'`)) {
      try { await this.wecke(p.id); } catch (e) { fehler = (e as Error).message; }
    }
    await this.db.query(`INSERT INTO lauf (id, zuletzt, fehler) VALUES ('herzschlag', now(), $1) ON CONFLICT (id) DO UPDATE SET zuletzt = now(), fehler = $1`, [fehler]);
  }
}
