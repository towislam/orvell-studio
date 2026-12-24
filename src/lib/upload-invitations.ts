import { freeTrial, isFreeTrial } from '@/lib/pricing-catalog';
import { z } from 'zod';
import { PUBLIC_SITE_ORIGIN } from '@/lib/site-url';

/**
 * Rules for per-order upload invitations, free of database, email and MASV code so they can be tested.
 * An invitation is a personal link for one paid order. It is used up only when MASV itself confirms that
 * one package was completed; interrupted, failed and unconfirmed uploads never use it up.
 */
export const INVITATION_DAYS = 14;
export const COMPLETION_GRACE_HOURS = 24;
/** An upload that reported in within this time is treated as still running in another window. */
export const ACTIVE_UPLOAD_WINDOW_MS = 3 * 60_000;
/** After the browser says "finished", a new upload waits this long for MASV's confirmation. */
export const CONFIRMATION_WAIT_MS = 15 * 60_000;

export type InvitationStatus = 'active' | 'completed' | 'revoked';
export type InvitationState = InvitationStatus | 'expired';
export type AttemptStatus = 'started' | 'reported' | 'verified' | 'extra' | 'late' | 'failed' | 'abandoned';
export type InvitationRecord = { status: InvitationStatus; expiresAt: string };
export type AttemptRecord = { status: AttemptStatus; startedAt: string; lastSeenAt: string; reportedAt: string | null };

export function expiryFor(issuedAt: Date): Date {
  return new Date(issuedAt.getTime() + INVITATION_DAYS * 86_400_000);
}

export function invitationState(invitation: InvitationRecord, now: Date): InvitationState {
  if (invitation.status !== 'active') return invitation.status;
  return now.getTime() < Date.parse(invitation.expiresAt) ? 'active' : 'expired';
}

/** A free trial takes at least as many files as it returns and no more than its limit; other orders have no limit. */
export function fileCountAllowed(packageLabel: string, count: number): boolean {
  return !isFreeTrial(packageLabel) || (count >= freeTrial.photographs && count <= freeTrial.uploadLimit);
}

export type StartRefusal = 'expired' | 'completed' | 'revoked' | 'upload_in_progress' | 'awaiting_confirmation';

/** Whether a new upload may begin. Only one upload runs at a time, and never after expiry. */
export function canStartAttempt(invitation: InvitationRecord, attempts: AttemptRecord[], now: Date): { ok: true } | { ok: false; reason: StartRefusal } {
  const state = invitationState(invitation, now);
  if (state !== 'active') return { ok: false, reason: state };
  const time = now.getTime();
  if (attempts.some((attempt) => attempt.status === 'reported' && attempt.reportedAt !== null && time - Date.parse(attempt.reportedAt) < CONFIRMATION_WAIT_MS)) return { ok: false, reason: 'awaiting_confirmation' };
  if (attempts.some((attempt) => attempt.status === 'started' && time - Date.parse(attempt.lastSeenAt) < ACTIVE_UPLOAD_WINDOW_MS)) return { ok: false, reason: 'upload_in_progress' };
  return { ok: true };
}

/**
 * What MASV's confirmation of a completed package means. An upload started before the invitation expired
 * still counts when it completes within the grace period; anything later is kept aside for the owner.
 */
export function confirmationOutcome(invitation: Pick<InvitationRecord, 'expiresAt'>, attempt: Pick<AttemptRecord, 'startedAt' | 'reportedAt'>, now: Date): { outcome: 'verified' | 'late'; completedAt: string } {
  const expires = Date.parse(invitation.expiresAt);
  const completed = attempt.reportedAt ? Date.parse(attempt.reportedAt) : now.getTime();
  const inTime = Date.parse(attempt.startedAt) < expires && completed <= expires + COMPLETION_GRACE_HOURS * 3_600_000;
  return { outcome: inTime ? 'verified' : 'late', completedAt: new Date(completed).toISOString() };
}

// ---- The personal link -------------------------------------------------------------------------------

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
export const isInvitationToken = (value: unknown): value is string => typeof value === 'string' && TOKEN.test(value);

/** 256 random bits. Only its hash is stored, so the stored record cannot recreate the link. */
export function newInvitationToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function hashInvitationToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export const invitationLink = (token: string) => `${PUBLIC_SITE_ORIGIN}/upload/${token}`;

// ---- Project information ------------------------------------------------------------------------------

export const projectInfoSchema = z.object({
  weddingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the wedding date.').refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), 'Choose the wedding date.'),
  projectName: z.string().trim().min(1, 'Enter a project name.').max(120, 'Keep the project name under 120 characters.'),
  editingPreferences: z.string().trim().max(5000, 'Keep this under 5,000 characters.'),
  specialInstructions: z.string().trim().max(5000, 'Keep this under 5,000 characters.'),
  /** One of the styles the portal form offers; empty when the portal offers none. */
  editingStyle: z.string().trim().max(120).default(''),
});
export type ProjectInfo = z.infer<typeof projectInfoSchema>;

// ---- Portfolio and marketing permission -----------------------------------------------------------------

export const PORTFOLIO_PERMISSION_REQUIRED = 'Please choose YES or NO for portfolio and marketing permission.';
export const portfolioPermissionSchema = z.enum(['yes', 'no']);
export type PortfolioPermission = z.infer<typeof portfolioPermissionSchema>;

/** The stored answer as the upload page and admin read it. No answer is never YES. */
export function portfolioPermissionAnswer(recorded: boolean | null | undefined): PortfolioPermission | null {
  return recorded === true ? 'yes' : recorded === false ? 'no' : null;
}

/**
 * What to do with the answer sent with an upload. An answer already on the order is kept, so a retry or a
 * refreshed page never replaces it; without one, the customer must choose, and either choice lets them go on.
 */
export function portfolioPermissionToSave(recorded: boolean | null | undefined, submitted: PortfolioPermission | undefined): { ok: true; save: boolean | null } | { ok: false } {
  if (recorded === true || recorded === false) return { ok: true, save: null };
  if (submitted !== 'yes' && submitted !== 'no') return { ok: false };
  return { ok: true, save: submitted === 'yes' };
}

/** The order reference always leads the package name, so no customer has to type it. */
export function packageName(orderReference: string, projectName: string): string {
  return `${orderReference} - ${projectName.trim()}`.slice(0, 200);
}

export function packageDescription(orderReference: string, orderPackage: string, info: ProjectInfo): string {
  const lines = [`ORVELL Studio order ${orderReference} (${orderPackage})`, `Wedding date: ${info.weddingDate}`];
  if (info.editingStyle) lines.push(`Editing style: ${info.editingStyle}`);
  if (info.editingPreferences) lines.push(`Editing preferences: ${info.editingPreferences}`);
  if (info.specialInstructions) lines.push(`Special editing instructions: ${info.specialInstructions}`);
  return lines.join('\n').slice(0, 2000);
}

// ---- The MASV portal -----------------------------------------------------------------------------------

/** The portal's short name from its web address (the first part of the host), or null when it has none. */
export function portalSubdomain(address: string | null | undefined): string | null {
  if (!address) return null;
  try {
    const url = new URL(address.trim());
    const labels = url.hostname.toLowerCase().split('.');
    const first = labels[0] ?? '';
    return url.protocol === 'https:' && labels.length >= 3 && /^[a-z0-9][a-z0-9-]{0,62}$/.test(first) ? first : null;
  } catch {
    return null;
  }
}

export type PortalFormField = { name: string; label: string; type: string; visibility: string; options?: string[] };
export type FormValues = ProjectInfo & { orderReference: string; packageName: string; description: string; senderEmail: string; studioName: string };

/** The exact name of the portal form field that carries the order reference to the production engine. */
export const ORDER_REFERENCE_FIELD = 'orvell_order_reference';

const fieldText = (field: PortalFormField) => `${field.label} ${field.name.replace(/_/g, ' ')}`.toLowerCase();
const isStyleChoice = (field: PortalFormField) => field.type === 'dropdown' && /\bstyle\b/.test(fieldText(field));
const isWrittenPreferences = (field: PortalFormField) => field.type !== 'dropdown' && !/\bspecial\b|\binstructions?\b/.test(fieldText(field)) && /\bpreferences?\b|\bstyle\b|\bediting\b/.test(fieldText(field));

/** The editing styles the portal form lets a customer choose from; empty when it has no such list. */
export function editingStyleOptions(fields: PortalFormField[]): string[] {
  return fields.find((field) => isStyleChoice(field) && field.visibility !== 'hidden' && field.visibility !== 'readonly')?.options ?? [];
}

/** Whether the portal form has the field that carries the order reference under its exact name. */
export const hasOrderReferenceField = (fields: PortalFormField[]) => fields.some((field) => field.name === ORDER_REFERENCE_FIELD);

/**
 * Answers the portal's own form with the customer's project information, matching each field by its exact
 * name, its kind or its label. A list field only ever receives one of its own choices. A required field that
 * cannot be matched stops the upload rather than sending a guess.
 */
export function portalFormResponse(fields: PortalFormField[], values: FormValues): { ok: true; body: Record<string, { value: string }> } | { ok: false; unmatched: string[] } {
  const body: Record<string, { value: string }> = {};
  const unmatched: string[] = [];
  // Without a field of its own, the customer's written preferences travel with the instructions.
  const instructions = fields.some(isWrittenPreferences) ? values.specialInstructions || 'None' : [values.editingPreferences, values.specialInstructions].filter(Boolean).join('\n\n') || 'None';
  for (const field of fields) {
    if (field.visibility === 'hidden' || field.visibility === 'readonly') continue;
    const text = fieldText(field);
    const value =
      field.name === ORDER_REFERENCE_FIELD ? values.orderReference
      : field.type === 'package_name' ? values.packageName
      : field.type === 'package_description' ? values.description
      : field.type === 'sender_email' || field.type === 'email' ? values.senderEmail
      : field.type === 'dropdown' ? (isStyleChoice(field) && (field.options ?? []).includes(values.editingStyle) ? values.editingStyle : null)
      : /\border\b|\breference\b/.test(text) ? values.orderReference
      : field.type === 'date' || /\bwedding\b|\bdate\b/.test(text) ? values.weddingDate.replace(/-/g, '/')
      : /\bproject\b/.test(text) ? values.projectName
      : /\bstudio\b|\bbusiness\b|\bphotographer\b/.test(text) ? values.studioName
      : /\bspecial\b|\binstructions?\b/.test(text) ? instructions
      : /\bpreferences?\b|\bstyle\b|\bediting\b/.test(text) ? values.editingPreferences || 'None'
      : null;
    if (value) body[field.name] = { value };
    else if (field.visibility === 'required') unmatched.push(field.label || field.name);
  }
  return unmatched.length ? { ok: false, unmatched } : { ok: true, body };
}

/** Whether customer uploads can run at all: both the portal address and the MASV key are needed. */
export function uploadsReadiness(portalAddress: string | null, apiKeyConfigured: boolean): { ready: true; subdomain: string } | { ready: false; reason: 'no_portal' | 'no_api_key' } {
  const subdomain = portalSubdomain(portalAddress);
  if (!subdomain) return { ready: false, reason: 'no_portal' };
  if (!apiKeyConfigured) return { ready: false, reason: 'no_api_key' };
  return { ready: true, subdomain };
}

// ---- Confirming completion with MASV --------------------------------------------------------------------

export type OpenAttempt = AttemptRecord & { id: string; packageId: string };
export type ConfirmationResult = 'verified' | 'extra' | 'late' | 'unconfirmed';
export type ConfirmDeps = {
  now: () => Date;
  /** MASV's own record of the sender's packages in the portal: package id -> state. */
  packageStates: () => Promise<Map<string, string>>;
  /** Saves the outcome in one step; the database lets only the first confirmed upload use the invitation. */
  record: (attemptId: string, outcome: 'verified' | 'late', completedAt: string) => Promise<'verified' | 'extra' | 'late' | 'not_found'>;
  markChecked: (attemptIds: string[]) => Promise<void>;
};

/**
 * Asks MASV about every upload that is still open and records the ones MASV says are finalized.
 * The browser's own "finished" message is never enough: without MASV's confirmation nothing changes.
 */
export async function confirmOpenAttempts(invitation: Pick<InvitationRecord, 'expiresAt'>, attempts: OpenAttempt[], deps: ConfirmDeps): Promise<{ checked: boolean; results: Record<string, ConfirmationResult> }> {
  const open = attempts.filter((attempt) => attempt.status === 'started' || attempt.status === 'reported').sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const results: Record<string, ConfirmationResult> = {};
  if (!open.length) return { checked: false, results };
  let states: Map<string, string>;
  try {
    states = await deps.packageStates();
  } catch {
    for (const attempt of open) results[attempt.id] = 'unconfirmed';
    return { checked: false, results };
  }
  for (const attempt of open) {
    if (states.get(attempt.packageId) !== 'finalized') {
      results[attempt.id] = 'unconfirmed';
      continue;
    }
    const { outcome, completedAt } = confirmationOutcome(invitation, attempt, deps.now());
    const recorded = await deps.record(attempt.id, outcome, completedAt);
    results[attempt.id] = recorded === 'not_found' ? 'unconfirmed' : recorded;
  }
  await deps.markChecked(open.map((attempt) => attempt.id));
  return { checked: true, results };
}

// ---- Checking outstanding uploads in the background ------------------------------------------------------

/** The background check keeps asking this long after the grace period, so an upload ending right on it is still recorded. */
export const BACKGROUND_CHECK_MARGIN_MS = 3_600_000;
/** The most invitations one background run asks MASV about; the least recently checked go first. */
export const BACKGROUND_CHECK_BATCH = 30;

/** An invitation is still checked in the background until its 14 days, the 24-hour allowance and the margin have all passed. */
export function isWithinBackgroundCheck(expiresAt: string, now: Date): boolean {
  return now.getTime() < Date.parse(expiresAt) + COMPLETION_GRACE_HOURS * 3_600_000 + BACKGROUND_CHECK_MARGIN_MS;
}
/** Invitations that expire after this moment are still checked in the background. */
export const backgroundCheckCutoff = (now: Date) => new Date(now.getTime() - COMPLETION_GRACE_HOURS * 3_600_000 - BACKGROUND_CHECK_MARGIN_MS);

export type BackgroundCheckOutcome = 'confirmed' | 'nothing_new' | 'masv_unavailable' | 'skipped' | 'failed';

/**
 * One invitation's turn in the background check. It only decides whether to ask and reports what happened:
 * the asking and recording are the same confirmOpenAttempts rules every other check uses. It never throws,
 * so one invitation that cannot be checked does not stop the others.
 */
export async function backgroundCheckInvitation(
  invitation: { expiresAt: string },
  now: Date,
  check: () => Promise<{ checked: boolean; results: Record<string, ConfirmationResult> }>,
): Promise<{ outcome: BackgroundCheckOutcome; results: Record<string, ConfirmationResult> }> {
  if (!isWithinBackgroundCheck(invitation.expiresAt, now)) return { outcome: 'skipped', results: {} };
  try {
    const { checked, results } = await check();
    const outcomes = Object.values(results);
    if (!checked && outcomes.length) return { outcome: 'masv_unavailable', results };
    return { outcome: outcomes.some((result) => result !== 'unconfirmed') ? 'confirmed' : 'nothing_new', results };
  } catch {
    return { outcome: 'failed', results: {} };
  }
}
