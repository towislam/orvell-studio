import { privacySections, privacyUpdated } from '@/lib/privacy-policy';
import { termsSections, termsUpdated } from '@/lib/terms-and-conditions';

/**
 * The legal documents customers accept at checkout, by version label. A label names one exact text: the
 * legal-versions test pins each current text by SHA-256, so changing the words without a new label fails.
 * A new version gets a new label here, on the Payment Links' metadata and on the page; old labels stay.
 *
 * The Data Processing Schedule (photographer orders) has no approved text yet. Until the owner supplies the
 * legally reviewed wording, `dps` is null and photographer orders cannot get a complete acceptance record: the
 * engine then keeps their photographs local only (it never uses outside AI for them).
 */
export const legalVersions = {
  terms: { label: 'terms-2026-12-22', effective: termsUpdated },
  privacy: { label: 'privacy-2026-12-22', effective: privacyUpdated },
  dps: null as { label: string; effective: string } | null,
};

export type LegalDocumentKind = 'terms' | 'privacy' | 'dps';

/** The label of the version in force now, or null when there is none (dps until it is approved). */
export function currentLegalVersion(kind: LegalDocumentKind): string | null {
  return legalVersions[kind]?.label ?? null;
}

/** The text a label stands for, as canonical JSON, for the pinning test. */
export function legalText(kind: 'terms' | 'privacy'): string {
  return JSON.stringify(kind === 'terms' ? termsSections : privacySections);
}
