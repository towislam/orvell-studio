import { freeTrial, isFreeTrial } from '@/lib/pricing-catalog';
import { isProductionOrder } from '@/lib/test-orders';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import type { Json } from '@/integrations/supabase/types';
import { sendTemplateEmail } from '@/lib/email-templates/send-email';
import { CONTACT } from '@/lib/email-templates/shared';
import { MasvError, createPortalPackage, portalFormFields, portalPackageStates, resolvePortal, submitPortalForm } from '@/lib/masv.server';
import { alertOwner, notifyFilesReceived } from '@/lib/notifications.server';
import {
  BACKGROUND_CHECK_BATCH, backgroundCheckCutoff, backgroundCheckInvitation, canStartAttempt, confirmOpenAttempts, editingStyleOptions, expiryFor, hasOrderReferenceField, portfolioPermissionAnswer, portfolioPermissionToSave, type PortfolioPermission, hashInvitationToken, invitationLink, invitationState, isInvitationToken, newInvitationToken,
  fileCountAllowed, packageDescription, packageName, portalFormResponse, uploadsReadiness,
  type AttemptStatus, type BackgroundCheckOutcome, type ConfirmationResult, type InvitationState, type InvitationStatus, type OpenAttempt, type ProjectInfo, type StartRefusal,
} from '@/lib/upload-invitations';

// Database, email and MASV access for upload invitations. The rules themselves live in upload-invitations.ts.
// Logs carry ids and outcomes only: never the link, the package token, keys or customer details.

const log = (level: 'info' | 'error', fields: Record<string, unknown>) => console[level]('[upload-invitations]', JSON.stringify(fields));

async function recordEvent(invitationId: string, orderId: string, event: string, detail: Record<string, Json> = {}): Promise<void> {
  const { error } = await supabaseAdmin.from('upload_invitation_events').insert({ invitation_id: invitationId, order_id: orderId, event, detail });
  if (error) log('error', { invitation: invitationId, event, outcome: 'event_not_recorded' });
}

/** Whether customer uploads can run: the portal address from Settings and the MASV key must both exist. */
export async function uploadReadiness() {
  const { data } = await supabaseAdmin.from('admin_settings').select('masv_upload_portal_url').maybeSingle();
  return uploadsReadiness(data?.masv_upload_portal_url ?? null, Boolean(process.env['MASV_API_KEY']));
}

export type IssueOutcome = 'sent' | 'uploads_not_ready' | 'already_issued' | 'order_not_eligible' | 'email_suppressed' | 'email_failed' | 'failed';

/**
 * Creates the personal upload link for a paid order and emails it. The link exists only in that email:
 * the database keeps a hash. Never throws, because the order it follows already exists.
 */
export async function issueInvitationForOrder(orderId: string, reason: 'order_created' | 'admin_issue', issuedBy: string | null): Promise<{ outcome: IssueOutcome; detail?: string }> {
  let invitationId: string | null = null;
  try {
    const ready = await uploadReadiness();
    if (!ready.ready) return done(orderId, reason, { outcome: 'uploads_not_ready', detail: ready.reason });
    const { data: order, error } = await supabaseAdmin.from('orders').select('id, order_reference, package_name, photograph_count, payment_status, stripe_payment_reference, photographer:photographers!inner(name, email)').eq('id', orderId).maybeSingle();
    if (error) throw new Error(`order lookup failed: ${error.code}`);
    if (!order || !isProductionOrder(order)) return done(orderId, reason, { outcome: 'order_not_eligible' });

    const token = newInvitationToken();
    const expiresAt = expiryFor(new Date());
    const { data: created, error: issueError } = await supabaseAdmin.rpc('issue_upload_invitation', { p_order_id: orderId, p_token_hash: await hashInvitationToken(token), p_expires_at: expiresAt.toISOString(), p_reason: reason, p_issued_by: issuedBy as string });
    if (issueError) throw new Error(`invitation could not be created: ${issueError.code}`);
    if (typeof created !== 'string') return done(orderId, reason, { outcome: 'already_issued' });
    invitationId = created;

    const customer = order.photographer;
    let emailOutcome: 'sent' | 'email_suppressed' | 'email_failed';
    try {
      const result = await sendTemplateEmail('upload-instructions', customer.email, {
        templateData: {
          ...(customer.name && customer.name !== customer.email ? { name: customer.name } : {}),
          orderReference: order.order_reference,
          packageName: order.package_name,
          photographs: order.photograph_count.toLocaleString('en-GB'),
          ...(isFreeTrial(order.package_name) ? { uploadLimit: freeTrial.uploadLimit } : {}),
          uploadUrl: invitationLink(token),
          expiresOn: expiresAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' }),
        },
        idempotencyKey: `upload-instructions-${invitationId}`,
        replyTo: CONTACT,
        // The customer cannot complete their order without this link: sent without the unsubscribe footer.
        essential: true,
      });
      emailOutcome = result.sent ? 'sent' : 'email_suppressed';
    } catch {
      emailOutcome = 'email_failed';
    }
    if (emailOutcome === 'sent') {
      const now = new Date().toISOString();
      await supabaseAdmin.from('upload_invitations').update({ email_sent_at: now }).eq('id', invitationId);
      await supabaseAdmin.from('orders').update({ upload_email_sent_at: now }).eq('id', orderId).is('upload_email_sent_at', null);
    }
    await recordEvent(invitationId, orderId, emailOutcome === 'sent' ? 'email_sent' : emailOutcome);
    if (emailOutcome !== 'sent' && reason === 'order_created') {
      await alertOwner(`upload-email-${orderId}`, 'An upload invitation could not be emailed', 'The order was saved and its upload invitation was created, but the email with the customer’s personal link did not go out. Issue a new invitation from the order page.', `/admin/orders/${orderId}`, 'Open the order');
    }
    return done(orderId, reason, { outcome: emailOutcome }, invitationId);
  } catch (error) {
    log('error', { order: orderId, reason, invitation: invitationId, outcome: 'failed', error: error instanceof Error ? error.message.slice(0, 120) : 'unknown' });
    if (reason === 'order_created') await alertOwner(`upload-invitation-${orderId}`, 'An upload invitation could not be created', 'The order itself was saved, but its upload invitation was not created. Issue one from the order page.', `/admin/orders/${orderId}`, 'Open the order');
    return { outcome: 'failed' };
  }
}

function done(orderId: string, reason: string, result: { outcome: IssueOutcome; detail?: string }, invitationId: string | null = null) {
  log('info', { order: orderId, reason, invitation: invitationId, ...result });
  return result;
}

/** Cancels the usable invitation of an order, if it has one. The caller has confirmed the administrator role. */
export async function revokeInvitationForOrder(orderId: string): Promise<{ revoked: boolean }> {
  const { data, error } = await supabaseAdmin.from('upload_invitations').update({ status: 'revoked', revoked_at: new Date().toISOString() }).eq('order_id', orderId).eq('status', 'active').select('id');
  if (error) throw new Error(`invitation could not be cancelled: ${error.code}`);
  for (const row of data) await recordEvent(row.id, orderId, 'revoked', { because: 'administrator' });
  log('info', { order: orderId, outcome: 'revoked', count: data.length });
  return { revoked: data.length > 0 };
}

// ---- The customer's upload page ----------------------------------------------------------------------------

const INVITATION_SELECT = 'id, order_id, status, expires_at, opened_at, order:orders!inner(id, order_reference, package_name, photograph_count, wedding_date, project_name, editing_style, portfolio_permission, portfolio_permission_withdrawn_at, style_preferences, editing_instructions, photographer:photographers!inner(email, name, business_name))';
const ATTEMPT_SELECT = 'id, masv_package_id, status, started_at, last_seen_at, reported_at';

type Loaded = NonNullable<Awaited<ReturnType<typeof loadByToken>>>;

async function loadByToken(token: unknown) {
  if (!isInvitationToken(token)) return null;
  const { data: invitation, error } = await supabaseAdmin.from('upload_invitations').select(INVITATION_SELECT).eq('token_hash', await hashInvitationToken(token)).maybeSingle();
  if (error) throw new Error(`invitation lookup failed: ${error.code}`);
  if (!invitation) return null;
  return { invitation, attempts: await loadAttempts(invitation.id) };
}

async function loadAttempts(invitationId: string): Promise<OpenAttempt[]> {
  const { data, error } = await supabaseAdmin.from('upload_attempts').select(ATTEMPT_SELECT).eq('invitation_id', invitationId).order('started_at');
  if (error) throw new Error(`attempt lookup failed: ${error.code}`);
  return data.map((row) => ({ id: row.id, packageId: row.masv_package_id, status: row.status as AttemptStatus, startedAt: row.started_at, lastSeenAt: row.last_seen_at, reportedAt: row.reported_at }));
}

const recordOf = (loaded: { invitation: { status: string; expires_at: string } }) => ({ status: loaded.invitation.status as InvitationStatus, expiresAt: loaded.invitation.expires_at });

/**
 * Checks every open upload of one invitation against MASV's own record. Only a package MASV reports as
 * finalized is recorded; the first one uses the invitation up and moves the order on.
 */
async function checkWithMasv(invitation: { id: string; order_id: string; expires_at: string }, senderEmail: string, attempts: OpenAttempt[]): Promise<{ checked: boolean; results: Record<string, ConfirmationResult> }> {
  const open = attempts.filter((attempt) => attempt.status === 'started' || attempt.status === 'reported');
  if (!open.length) return { checked: false, results: {} };
  const ready = await uploadReadiness();
  const apiKey = process.env['MASV_API_KEY'];
  if (!ready.ready || !apiKey) return { checked: false, results: Object.fromEntries(open.map((attempt) => [attempt.id, 'unconfirmed' as const])) };
  const earliest = Math.min(...open.map((attempt) => Date.parse(attempt.startedAt)));
  const { checked, results } = await confirmOpenAttempts({ expiresAt: invitation.expires_at }, attempts, {
    now: () => new Date(),
    async packageStates() {
      try {
        const portal = await resolvePortal(ready.subdomain);
        if (!portal) throw new MasvError('portal_lookup', 404);
        return await portalPackageStates(portal.id, apiKey, { sender: senderEmail, createdAfter: new Date(earliest - 5 * 60_000).toISOString() });
      } catch (error) {
        log('error', { invitation: invitation.id, order: invitation.order_id, outcome: 'masv_unavailable', ...(error instanceof MasvError ? { step: error.step, status: error.status } : { step: 'unknown', status: 0 }) });
        throw error;
      }
    },
    async record(attemptId, outcome, completedAt) {
      const { data, error } = await supabaseAdmin.rpc('record_upload_confirmation', { p_attempt_id: attemptId, p_outcome: outcome, p_completed_at: completedAt });
      if (error) throw new Error(`confirmation could not be recorded: ${error.code}`);
      return data as 'verified' | 'extra' | 'late' | 'not_found';
    },
    async markChecked(ids) {
      await supabaseAdmin.from('upload_attempts').update({ last_checked_at: new Date().toISOString() }).in('id', ids);
    },
  });
  log('info', { invitation: invitation.id, order: invitation.order_id, checked, results });
  const outcomes = Object.values(results);
  if (outcomes.includes('verified')) await notifyFilesReceived(invitation.order_id, invitation.id);
  if (outcomes.includes('extra')) await alertOwner(`upload-extra-${invitation.id}`, 'A second upload arrived for one order', 'MASV confirmed another completed package for an order whose invitation was already used. The first upload counts; please check the extra package in MASV.', `/admin/orders/${invitation.order_id}`, 'Open the order');
  if (outcomes.includes('late')) await alertOwner(`upload-late-${invitation.id}`, 'An upload completed after its invitation ran out', 'MASV confirmed a package that finished outside the invitation’s 14 days and 24-hour allowance. The order was not marked as received; decide on the order page whether to accept it.', `/admin/orders/${invitation.order_id}`, 'Open the order');
  return { checked, results };
}

const confirmWithMasv = async (invitation: { id: string; order_id: string; expires_at: string }, senderEmail: string, attempts: OpenAttempt[]) => (await checkWithMasv(invitation, senderEmail, attempts)).results;

export type UploadView =
  | { state: 'invalid' }
  | {
      state: InvitationState;
      orderReference: string;
      packageName: string;
      photographs: number;
      expiresAt: string;
      /** False while the portal address or MASV key is missing: the page then says uploads are not open. */
      uploadsOpen: boolean;
      /** The browser reported a finished upload that MASV has not confirmed yet. */
      awaitingConfirmation: boolean;
      info: { weddingDate: string; projectName: string; editingPreferences: string; specialInstructions: string; editingStyle: string } | null;
      /** The editing styles the MASV portal form offers; the customer picks one when there are any. */
      styleOptions: string[];
      /** The portfolio and marketing answer already on the order; null until the customer has chosen. */
      portfolioPermission: PortfolioPermission | null;
    };

/** What the upload page shows for a link. An unknown link reveals nothing. */
export async function viewInvitation(token: unknown): Promise<UploadView> {
  let loaded = await loadByToken(token);
  if (!loaded) return { state: 'invalid' };
  const { invitation } = loaded;
  if (!invitation.opened_at) {
    const { data } = await supabaseAdmin.from('upload_invitations').update({ opened_at: new Date().toISOString() }).eq('id', invitation.id).is('opened_at', null).select('id');
    if (data?.length) await recordEvent(invitation.id, invitation.order_id, 'opened');
  }
  if (invitation.status === 'active' && loaded.attempts.some((attempt) => attempt.status === 'reported')) {
    try {
      await confirmWithMasv(invitation, invitation.order.photographer.email, loaded.attempts);
      loaded = (await loadByToken(token)) ?? loaded;
    } catch {
      // The page still loads; the check runs again the next time it is opened.
    }
  }
  const order = loaded.invitation.order;
  const state = invitationState(recordOf(loaded), new Date());
  const ready = await uploadReadiness();
  let styleOptions: string[] = [];
  const apiKey = process.env['MASV_API_KEY'];
  if (state === 'active' && ready.ready && apiKey) {
    try {
      const portal = await resolvePortal(ready.subdomain);
      if (portal) styleOptions = editingStyleOptions(await portalFormFields(portal.id, apiKey));
    } catch {
      // The page still loads; starting the upload asks MASV again and refuses if a style is needed.
    }
  }
  return {
    state,
    orderReference: order.order_reference,
    packageName: order.package_name,
    photographs: order.photograph_count,
    expiresAt: loaded.invitation.expires_at,
    uploadsOpen: ready.ready,
    styleOptions,
    portfolioPermission: state === 'active' ? (order.portfolio_permission_withdrawn_at ? 'no' : portfolioPermissionAnswer(order.portfolio_permission)) : null,
    awaitingConfirmation: loaded.attempts.some((attempt) => attempt.status === 'reported'),
    info: state === 'active' ? { weddingDate: order.wedding_date ?? '', projectName: order.project_name ?? '', editingPreferences: order.style_preferences, specialInstructions: order.editing_instructions, editingStyle: order.editing_style ?? '' } : null,
  };
}

export type StartResult = { ok: true; attemptId: string; packageId: string; packageToken: string } | { ok: false; reason: StartRefusal | 'invalid' | 'uploads_closed' | 'upload_unavailable' | 'style_required' | 'permission_required' | 'trial_file_count' };

/**
 * Saves the project information against the order and opens one MASV package for this upload. The package
 * token returned to the browser can only add files to that one package.
 */
export async function startAttempt(token: unknown, info: ProjectInfo, files: { count: number; bytes: number }, permission?: PortfolioPermission): Promise<StartResult> {
  let loaded = await loadByToken(token);
  if (!loaded) return { ok: false, reason: 'invalid' };
  const { invitation } = loaded;
  const order = invitation.order;
  try {
    // An earlier upload may have completed without its "finished" message arriving; MASV is asked first.
    if (invitation.status === 'active' && loaded.attempts.some((attempt) => attempt.status === 'started' || attempt.status === 'reported')) {
      await confirmWithMasv(invitation, order.photographer.email, loaded.attempts);
      loaded = (await loadByToken(token)) ?? loaded;
    }
  } catch {
    // MASV could not be asked; the rules below still decide from what is recorded.
  }
  const allowed = canStartAttempt(recordOf(loaded), loaded.attempts, new Date());
  if (!allowed.ok) return { ok: false, reason: allowed.reason };
  if (!fileCountAllowed(order.package_name, files.count)) return { ok: false, reason: 'trial_file_count' };
  const ready = await uploadReadiness();
  const apiKey = process.env['MASV_API_KEY'];
  if (!ready.ready || !apiKey) return { ok: false, reason: 'uploads_closed' };
  // A missing answer is never taken as YES: the customer must choose before anything is sent to MASV.
  const consent = portfolioPermissionToSave(loaded.invitation.order.portfolio_permission, permission);
  if (!consent.ok) return { ok: false, reason: 'permission_required' };

  try {
    const portal = await resolvePortal(ready.subdomain);
    if (!portal) throw new MasvError('portal_lookup', 404);
    const name = packageName(order.order_reference, info.projectName);
    const description = packageDescription(order.order_reference, order.package_name, info);
    const fields = await portalFormFields(portal.id, apiKey);
    // A style is taken only from the portal's own list, and one is needed whenever the portal offers a list.
    const styles = editingStyleOptions(fields);
    if (styles.length ? !styles.includes(info.editingStyle) : info.editingStyle !== '') return { ok: false, reason: 'style_required' };
    const { error: saveError } = await supabaseAdmin.from('orders').update({ wedding_date: info.weddingDate, project_name: info.projectName, editing_style: info.editingStyle || null, style_preferences: info.editingPreferences, editing_instructions: info.specialInstructions, project_info_submitted_at: new Date().toISOString() }).eq('id', order.id);
    if (saveError) throw new Error(`project information could not be saved: ${saveError.code}`);
    await recordEvent(invitation.id, order.id, 'project_info_saved');
    if (consent.save !== null) {
      // Written only while the order has no answer, so two windows or a retry cannot replace the first one.
      const { data: saved, error: consentError } = await supabaseAdmin.from('orders').update({ portfolio_permission: consent.save, portfolio_permission_at: new Date().toISOString() }).eq('id', order.id).is('portfolio_permission', null).select('id');
      if (consentError) throw new Error(`portfolio permission could not be saved: ${consentError.code}`);
      if (saved?.length) await recordEvent(invitation.id, order.id, 'portfolio_permission_saved', { answer: consent.save ? 'yes' : 'no' });
    }
    let formDataId: string | null = null;
    if (fields.length) {
      const customer = order.photographer;
      const response = portalFormResponse(fields, { ...info, orderReference: order.order_reference, packageName: name, description, senderEmail: customer.email, studioName: customer.business_name || customer.name || customer.email });
      if (!response.ok) {
        await recordEvent(invitation.id, order.id, 'attempt_not_started', { because: 'portal_form_unmatched', fields: response.unmatched.map((label) => label.slice(0, 80)) });
        await alertOwner(`masv-form-${ready.subdomain}`, 'The MASV portal form has a question the website cannot answer', `A customer could not start an upload because the portal form requires: ${response.unmatched.join(', ').slice(0, 300)}. Make those fields optional in MASV or tell us what they should contain.`, `/admin/orders/${order.id}`, 'Open the order');
        return { ok: false, reason: 'upload_unavailable' };
      }
      formDataId = await submitPortalForm(portal.id, apiKey, response.body);
    }
    const created = await createPortalPackage(portal.id, { name, description, sender: order.photographer.email, formDataId, accessCode: process.env['MASV_PORTAL_ACCESS_CODE'] ?? null });

    await supabaseAdmin.from('upload_attempts').update({ status: 'abandoned' }).eq('invitation_id', invitation.id).eq('status', 'started');
    const { data: attempt, error: attemptError } = await supabaseAdmin.from('upload_attempts').insert({ invitation_id: invitation.id, order_id: order.id, masv_package_id: created.id, file_count: files.count, total_bytes: files.bytes }).select('id').single();
    if (attemptError) throw new Error(`attempt could not be recorded: ${attemptError.code}`);
    await recordEvent(invitation.id, order.id, 'attempt_started', { attempt: attempt.id, package: created.id, files: files.count, bytes: files.bytes });
    log('info', { invitation: invitation.id, order: order.id, attempt: attempt.id, outcome: 'attempt_started' });
    return { ok: true, attemptId: attempt.id, packageId: created.id, packageToken: created.token };
  } catch (error) {
    const masv = error instanceof MasvError ? { step: error.step, status: error.status } : { step: 'record', status: 0 };
    log('error', { invitation: invitation.id, order: order.id, outcome: 'attempt_not_started', ...masv });
    await recordEvent(invitation.id, order.id, 'attempt_not_started', { because: masv.step, status: masv.status });
    await alertOwner(`masv-start-${order.id}-${new Date().toISOString().slice(0, 13)}`, 'A customer could not start their upload', `MASV did not accept the request to open an upload (step: ${masv.step}, status: ${masv.status}). Check the portal address in Settings and the MASV key.`, `/admin/orders/${order.id}`, 'Open the order');
    return { ok: false, reason: 'upload_unavailable' };
  }
}

/** Keeps a running upload marked as running, so a second window cannot start another. */
export async function touchAttempt(token: unknown, attemptId: string): Promise<{ ok: boolean }> {
  const loaded = await loadByToken(token);
  if (!loaded) return { ok: false };
  const { data } = await supabaseAdmin.from('upload_attempts').update({ last_seen_at: new Date().toISOString() }).eq('id', attemptId).eq('invitation_id', loaded.invitation.id).eq('status', 'started').select('id');
  return { ok: Boolean(data?.length) };
}

export type FinishStatus = 'received' | 'awaiting_confirmation' | 'kept_aside' | 'invalid';

/**
 * The browser says its upload finished. That alone changes nothing about the order: MASV is asked, and only
 * its confirmation marks the files as received.
 */
export async function reportFinished(token: unknown, attemptId: string): Promise<{ status: FinishStatus }> {
  const loaded = await loadByToken(token);
  if (!loaded || !loaded.attempts.some((attempt) => attempt.id === attemptId)) return { status: 'invalid' };
  const { invitation } = loaded;
  // An upload set aside for a newer one can still finish in its own window (a laptop that slept and woke),
  // so its "finished" message is checked with MASV like any other instead of being ignored.
  const { data } = await supabaseAdmin.from('upload_attempts').update({ status: 'reported', reported_at: new Date().toISOString() }).eq('id', attemptId).eq('invitation_id', invitation.id).in('status', ['started', 'abandoned']).select('id');
  if (data?.length) await recordEvent(invitation.id, invitation.order_id, 'upload_reported', { attempt: attemptId });
  for (let tries = 0; tries < 3; tries += 1) {
    try {
      const results = await confirmWithMasv(invitation, invitation.order.photographer.email, await loadAttempts(invitation.id));
      const result = results[attemptId];
      if (result === 'verified') return { status: 'received' };
      if (result === 'extra' || result === 'late') return { status: 'kept_aside' };
    } catch {
      // Asked again below, and again whenever the page or the order is opened.
    }
    const { data: current } = await supabaseAdmin.from('upload_attempts').select('status').eq('id', attemptId).maybeSingle();
    if (current?.status === 'verified') return { status: 'received' };
    if (current?.status === 'extra' || current?.status === 'late') return { status: 'kept_aside' };
    if (tries < 2) await new Promise((resolve) => setTimeout(resolve, 2500));
  }
  return { status: 'awaiting_confirmation' };
}

/** The browser gave up on an upload. The invitation stays usable. */
export async function reportFailed(token: unknown, attemptId: string, reason: 'cancelled' | 'error' | 'unreadable_files'): Promise<{ ok: boolean }> {
  const loaded = await loadByToken(token);
  if (!loaded) return { ok: false };
  const { invitation } = loaded;
  const { data } = await supabaseAdmin.from('upload_attempts').update({ status: 'failed', failure_reason: reason }).eq('id', attemptId).eq('invitation_id', invitation.id).eq('status', 'started').select('id');
  if (data?.length) await recordEvent(invitation.id, invitation.order_id, 'attempt_failed', { attempt: attemptId, because: reason });
  return { ok: Boolean(data?.length) };
}

/** Asks MASV again about every open upload of an order. The caller has confirmed the administrator role. */
export async function recheckOrderUploads(orderId: string): Promise<{ open: number; confirmed: number; masvReachable: boolean }> {
  const { data: invitations, error } = await supabaseAdmin.from('upload_invitations').select('id, order_id, expires_at, order:orders!inner(photographer:photographers!inner(email))').eq('order_id', orderId);
  if (error) throw new Error(`invitation lookup failed: ${error.code}`);
  let open = 0;
  let confirmed = 0;
  let masvReachable = true;
  for (const invitation of invitations) {
    const attempts = await loadAttempts(invitation.id);
    const pending = attempts.filter((attempt) => attempt.status === 'started' || attempt.status === 'reported');
    if (!pending.length) continue;
    open += pending.length;
    try {
      const results = await confirmWithMasv(invitation, invitation.order.photographer.email, attempts);
      confirmed += Object.values(results).filter((result) => result !== 'unconfirmed').length;
    } catch {
      masvReachable = false;
    }
  }
  return { open, confirmed, masvReachable };
}

// ---- The background check ------------------------------------------------------------------------------------

/**
 * The invitations that still have an upload MASV has not confirmed and are inside their checking period,
 * least recently checked first. Used by the scheduled background check; nothing here depends on a browser.
 */
export async function findOutstandingInvitations(): Promise<{ id: string }[]> {
  const { data: attempts, error } = await supabaseAdmin.from('upload_attempts').select('invitation_id').in('status', ['started', 'reported']).order('last_checked_at', { ascending: true, nullsFirst: true }).order('started_at').limit(500);
  if (error) throw new Error(`outstanding uploads could not be listed: ${error.code}`);
  const ids = [...new Set(attempts.map((attempt) => attempt.invitation_id))];
  if (!ids.length) return [];
  const { data: invitations, error: invitationError } = await supabaseAdmin.from('upload_invitations').select('id').in('id', ids).gt('expires_at', backgroundCheckCutoff(new Date()).toISOString());
  if (invitationError) throw new Error(`outstanding invitations could not be listed: ${invitationError.code}`);
  const current = new Set(invitations.map((invitation) => invitation.id));
  return ids.filter((id) => current.has(id)).slice(0, BACKGROUND_CHECK_BATCH).map((id) => ({ id }));
}

/**
 * The background check of one invitation: the same MASV question and the same recording as every other
 * check, so a finalized package is confirmed once and its email goes out once. Never throws.
 */
export async function recheckInvitationUploads(invitationId: string): Promise<{ outcome: BackgroundCheckOutcome }> {
  try {
    const { data: invitation, error } = await supabaseAdmin.from('upload_invitations').select('id, order_id, expires_at, order:orders!inner(photographer:photographers!inner(email))').eq('id', invitationId).maybeSingle();
    if (error) throw new Error(`invitation lookup failed: ${error.code}`);
    if (!invitation) return { outcome: 'skipped' };
    const { outcome } = await backgroundCheckInvitation({ expiresAt: invitation.expires_at }, new Date(), async () => checkWithMasv(invitation, invitation.order.photographer.email, await loadAttempts(invitation.id)));
    log(outcome === 'failed' ? 'error' : 'info', { invitation: invitation.id, order: invitation.order_id, source: 'background_check', outcome });
    return { outcome };
  } catch (error) {
    log('error', { invitation: invitationId, source: 'background_check', outcome: 'failed', error: error instanceof Error ? error.message.slice(0, 120) : 'unknown' });
    return { outcome: 'failed' };
  }
}

/** For the Settings page: whether MASV itself recognises the saved portal address. Never returns a key. */
export async function checkPortalWithMasv(): Promise<{ status: 'no_portal' | 'not_found' | 'unreachable' | 'found'; name?: string; apiKeySet: boolean; formFields?: number; unmatchedFields?: string[]; keyAccepted?: boolean; orderReferenceField?: boolean }> {
  const apiKey = process.env['MASV_API_KEY'];
  const { data } = await supabaseAdmin.from('admin_settings').select('masv_upload_portal_url').maybeSingle();
  const ready = uploadsReadiness(data?.masv_upload_portal_url ?? null, true);
  if (!ready.ready) return { status: 'no_portal', apiKeySet: Boolean(apiKey) };
  try {
    const portal = await resolvePortal(ready.subdomain);
    if (!portal) return { status: 'not_found', apiKeySet: Boolean(apiKey) };
    if (!apiKey) return { status: 'found', name: portal.name, apiKeySet: false };
    try {
      const fields = await portalFormFields(portal.id, apiKey);
      const sample = portalFormResponse(fields, { weddingDate: '2026-01-01', projectName: 'x', editingPreferences: 'x', specialInstructions: '', editingStyle: editingStyleOptions(fields)[0] ?? '', orderReference: 'x', packageName: 'x', description: 'x', senderEmail: 'x@example.com', studioName: 'x' });
      return { status: 'found', name: portal.name, apiKeySet: true, keyAccepted: true, formFields: fields.length, unmatchedFields: sample.ok ? [] : sample.unmatched, orderReferenceField: hasOrderReferenceField(fields) };
    } catch {
      return { status: 'found', name: portal.name, apiKeySet: true, keyAccepted: false };
    }
  } catch {
    return { status: 'unreachable', apiKeySet: Boolean(apiKey) };
  }
}
