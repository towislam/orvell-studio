import { dpsSections, dpsUpdated } from '@/lib/data-processing-schedule';
import { privacySections, privacyUpdated } from '@/lib/privacy-policy';
import { termsSections, termsUpdated } from '@/lib/terms-and-conditions';

/**
 * The legal documents customers accept at checkout, by version label. A label names one exact text: the
 * legal-versions test pins each current text by SHA-256, so changing the words without a new label fails.
 * A new version gets a new label here, on the Payment Links' metadata and on the page; old labels stay.
 *
 * The Data Processing Schedule applies to photographer orders: their acceptance is complete only when the
 * Payment Link's metadata also names the current `dps` label. Without a complete record the engine keeps the
 * order's photographs local only (it never uses outside AI for them).
 *
 * Earlier labels, kept so they are never reused: terms-2026-12-13, privacy-2026-12-13 (first published),
 * terms-2026-12-22, privacy-2026-12-22 (proprietor identity; no AI wording).
 * Superseded draft labels: terms-2026-12-22-r2, privacy-2026-12-22-r2, dps-2026-12-22.
 * terms-2026-12-22-r3 clarifies authorisation, lawful basis and provider preconditions and is unchanged since.
 * Superseded before publication: privacy-2026-12-22-r3, dps-2026-12-22-r2 (they still said "not verified for
 * this draft"). privacy-2026-12-22-r4 and dps-2026-12-22-r3 state Anthropic's published terms, its separate
 * 30-day retention and the transfer precondition instead. No existing order's acceptance is rewritten.
 * terms-2026-12-23-r4 replaces terms-2026-12-22-r3: orders come from individuals only (photographers are paused).
 * privacy-2026-12-23-r5 replaces privacy-2026-12-22-r4: it states the lawful basis for outside AI on direct orders.
 * privacy-2026-12-25-r6 replaces privacy-2026-12-23-r5: it adds Telegram, which carries the owner's own notifications.
 * terms-2026-12-25-r5 replaces terms-2026-12-23-r4: the target turnaround is 24–48 hours.
 * terms-2026-12-27-r6 replaces terms-2026-12-25-r5: the package prices are £0.30 per photograph.
 */
export const legalVersions = {
  terms: { label: 'terms-2026-12-27-r6', effective: termsUpdated },
  privacy: { label: 'privacy-2026-12-25-r6', effective: privacyUpdated },
  dps: { label: 'dps-2026-12-22-r3', effective: dpsUpdated },
};

export type LegalDocumentKind = 'terms' | 'privacy' | 'dps';

/** The label of the version in force now. */
export function currentLegalVersion(kind: LegalDocumentKind): string {
  return legalVersions[kind].label;
}

/** The text a label stands for, as canonical JSON, for the pinning test. */
export function legalText(kind: LegalDocumentKind): string {
  return JSON.stringify(kind === 'terms' ? termsSections : kind === 'privacy' ? privacySections : dpsSections);
}
