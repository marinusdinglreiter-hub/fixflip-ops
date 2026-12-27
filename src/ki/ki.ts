/** Zugang zum Sprachmodell. Alles andere im System kennt nur die Schnittstelle Ki, Tests setzen eine Attrappe ein. */
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { z } from 'zod';

export type Rolle = 'leser' | 'zweitleser' | 'pruefer' | 'council' | 'delegierer' | 'ueberwacher';
export interface Frage<T> { rolle: Rolle; system: string; text: string; pdf?: Uint8Array; schema: z.ZodType<T> }
export interface Antwort<T> { daten: T; modell: string; tokenEin: number; tokenAus: number }
export interface Ki {
  modell(rolle: Rolle): string;
  /** Tokens dieses Pakets, bevor es gestartet wird. */
  zaehle(f: Frage<unknown>): Promise<number>;
  frage<T>(f: Frage<T>): Promise<Antwort<T>>;
}
/** Unbrauchbare Antwort: wird verworfen, nicht repariert. */
export class Unbrauchbar extends Error {}

/**
 * Leser und Zweitleser müssen verschiedene Modelle sein. Für den Zweitleser ist ein Modell voreingestellt,
 * für das Anthropic keine 30-tägige Speicherung verlangt, weil hier ganze Dokumente mit Namen verarbeitet werden.
 */
const VOREINSTELLUNG: Record<Rolle, string> = {
  leser: 'claude-sonnet-5-6', zweitleser: 'claude-opus-5-5', pruefer: 'claude-opus-5-5',
  council: 'claude-opus-5-5', delegierer: 'claude-sonnet-5-6', ueberwacher: 'claude-opus-5-5',
};

export function kiAusUmgebung(env = process.env): Ki | null {
  if (!env.ANTHROPIC_API_KEY?.trim()) return null;
  const modell = (r: Rolle) => env[`MODELL_${r.toUpperCase()}`]?.trim() || VOREINSTELLUNG[r];
  if (modell('leser') === modell('zweitleser')) throw new Error('MODELL_LESER und MODELL_ZWEITLESER müssen verschieden sein');
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY.trim() });
  const inhalt = (f: Frage<unknown>) => [
    ...(f.pdf ? [{ type: 'document' as const, source: { type: 'base64' as const, media_type: 'application/pdf' as const, data: Buffer.from(f.pdf).toString('base64') } }] : []),
    { type: 'text' as const, text: f.text },
  ];
  return {
    modell,
    zaehle: async (f) => (await client.messages.countTokens({ model: modell(f.rolle), system: f.system, messages: [{ role: 'user', content: inhalt(f) }] })).input_tokens,
    frage: async (f) => {
      const m = await client.messages
        .stream({
          model: modell(f.rolle), max_tokens: 32_000, system: f.system, thinking: { type: 'adaptive' },
          output_config: { effort: 'high', format: zodOutputFormat(f.schema) },
          messages: [{ role: 'user', content: inhalt(f) }],
        })
        .finalMessage()
        .catch((e: unknown) => {
          // Fehler der Schnittstelle weiterreichen, kaputtes JSON verwerfen.
          if (e instanceof Anthropic.APIError) throw e;
          throw new Unbrauchbar(`Antwort nicht lesbar: ${(e as Error).message}`);
        });
      if (m.stop_reason !== 'end_turn') throw new Unbrauchbar(`Antwort unvollständig (${m.stop_reason})`);
      let roh: unknown;
      try {
        roh = JSON.parse(m.content.map((b) => (b.type === 'text' ? b.text : '')).join(''));
      } catch {
        throw new Unbrauchbar('Antwort ist kein JSON');
      }
      const p = f.schema.safeParse(roh);
      if (!p.success) throw new Unbrauchbar(`Falsches Format: ${p.error.issues[0]?.message}`);
      return { daten: p.data, modell: m.model, tokenEin: m.usage.input_tokens, tokenAus: m.usage.output_tokens };
    },
  };
}
