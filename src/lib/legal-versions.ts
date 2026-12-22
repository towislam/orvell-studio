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
 * The next drafts clarify authorisation, lawful basis and unverified provider safeguards; these substantive
 * changes have new labels and do not rewrite any existing order's acceptance.
 */
export const legalVersions = {
  terms: { label: 'terms-2026-12-22-r3', effective: termsUpdated },
  privacy: { label: 'privacy-2026-12-22-r3', effective: privacyUpdated },
  dps: { label: 'dps-2026-12-22-r2', effective: dpsUpdated },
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
