import { createHash } from 'node:crypto';

/** JSON mit fester Schlüsselreihenfolge, damit gleiche Inhalte gleich aussehen. */
export function stabil(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map((v) => stabil(v ?? null)).join(',')}]`;
  if (x instanceof Date) return JSON.stringify(x);
  if (x && typeof x === 'object')
    return `{${Object.entries(x).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}:${stabil(v)}`).join(',')}}`;
  return JSON.stringify(x) ?? 'null';
}
export const hash = (x: unknown): string => createHash('sha256').update(stabil(x)).digest('hex').slice(0, 16);
