import { z } from 'zod';
import { legalVersions } from '@/lib/legal-versions';

// A customer's objection to AI-assisted processing of their order. Every change is a new, permanent row in
// order_ai_objections (never an edit); the newest row decides. It never authorises anything: authorisation comes
// only from the order's terms acceptance. An objection blocks all outside AI on the Mac engine.

export type AiObjectionRow = { objected: boolean; recorded_at: string; policy_version: string };
export type EngineAiConsent = { status: 'declined' | 'granted'; recorded_at: string; policy_version: string } | null;

const rowSchema = z.object({ objected: z.boolean(), recorded_at: z.string().refine((v) => Number.isFinite(Date.parse(v))), policy_version: z.string().regex(/^[A-Za-z0-9._-]{1,32}$/) });

export function parseAiObjections(raw: unknown): AiObjectionRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r) => { const p = rowSchema.safeParse(r); return p.success ? [p.data] : []; });
}

/** The newest objection row, or null when the customer has never used the control. */
export function latestObjection(rows: AiObjectionRow[]): AiObjectionRow | null {
  return rows.reduce<AiObjectionRow | null>((best, r) => (!best || Date.parse(r.recorded_at) > Date.parse(best.recorded_at) ? r : best), null);
}

/** What the engine reads as ai_processing_consent: declined = objection (blocks), granted = no objection. */
export function engineAiConsent(raw: unknown): EngineAiConsent {
  const latest = latestObjection(parseAiObjections(raw));
  if (!latest) return null;
  return { status: latest.objected ? 'declined' : 'granted', recorded_at: new Date(latest.recorded_at).toISOString(), policy_version: latest.policy_version };
}

export const AI_OBJECTION_POLICY_VERSION = legalVersions.privacy.label;
export const aiObjectionInputSchema = z.object({ orderId: z.string().uuid(), objected: z.boolean() });
