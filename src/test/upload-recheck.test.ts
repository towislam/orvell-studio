import { describe, expect, it } from 'vitest';
import {
  BACKGROUND_CHECK_BATCH, backgroundCheckCutoff, backgroundCheckInvitation, confirmOpenAttempts, isWithinBackgroundCheck,
  type AttemptStatus, type BackgroundCheckOutcome, type OpenAttempt,
} from '@/lib/upload-invitations';

// The scheduled background check, run against a stand-in for the database and MASV. The stand-in's record()
// follows record_upload_confirmation: an attempt is settled once, and only the first finalized upload uses the
// invitation. The confirmation email is sent as the website sends it: when a check returns "verified".

type Invitation = { id: string; expiresAt: string; status: 'active' | 'completed' | 'revoked'; orderStatus: string };
const EXPIRES = '2026-12-15T10:00:00.000Z';

function world() {
  const invitations = new Map<string, Invitation>();
  const attempts = new Map<string, OpenAttempt & { invitationId: string }>();
  const masvStates = new Map<string, string>();
  const emails: string[] = [];
  const ownerAlerts: string[] = [];
  const state = { masvDown: false, masvCalls: 0, recordBroken: new Set<string>() };

  const addInvitation = (id: string, overrides: Partial<Invitation> = {}) => invitations.set(id, { id, expiresAt: EXPIRES, status: 'active', orderStatus: 'awaiting_file_upload', ...overrides });
  const addAttempt = (id: string, invitationId: string, packageId: string, overrides: Partial<OpenAttempt> = {}) =>
    attempts.set(id, { id, invitationId, packageId, status: 'started', startedAt: '2026-12-02T10:00:00.000Z', lastSeenAt: '2026-12-02T10:05:00.000Z', reportedAt: null, ...overrides });

  async function checkOne(invitationId: string, now: Date) {
    const invitation = invitations.get(invitationId)!;
    const own = [...attempts.values()].filter((attempt) => attempt.invitationId === invitationId);
    const answer = await confirmOpenAttempts({ expiresAt: invitation.expiresAt }, own, {
      now: () => now,
      packageStates: async () => {
        state.masvCalls += 1;
        if (state.masvDown) throw new Error('MASV unreachable');
        return new Map(masvStates);
      },
      record: async (attemptId, outcome) => {
        if (state.recordBroken.has(invitationId)) throw new Error('database unavailable');
        const attempt = attempts.get(attemptId)!;
        if (['verified', 'extra', 'late'].includes(attempt.status)) return attempt.status as 'verified' | 'extra' | 'late';
        const settled: AttemptStatus = invitation.status !== 'active' ? 'extra' : outcome;
        attempt.status = settled;
        if (settled === 'verified') {
          invitation.status = 'completed';
          if (invitation.orderStatus === 'awaiting_file_upload') invitation.orderStatus = 'files_received';
          for (const other of own) if (other.id !== attemptId && other.status === 'started') other.status = 'abandoned';
        }
        return settled as 'verified' | 'extra' | 'late';
      },
      markChecked: async () => undefined,
    });
    const outcomes = Object.values(answer.results);
    // One email per invitation, as the email service's own duplicate guard keeps it.
    if (outcomes.includes('verified') && !emails.includes(invitationId)) emails.push(invitationId);
    if (outcomes.includes('late') || outcomes.includes('extra')) ownerAlerts.push(invitationId);
    return answer;
  }

  /** One scheduled run: every invitation with an open upload, each in its own turn. */
  async function run(now: Date): Promise<Record<string, BackgroundCheckOutcome>> {
    const cutoff = backgroundCheckCutoff(now).getTime();
    const due = [...new Set([...attempts.values()].filter((attempt) => attempt.status === 'started' || attempt.status === 'reported').map((attempt) => attempt.invitationId))]
      .filter((id) => Date.parse(invitations.get(id)!.expiresAt) > cutoff)
      .slice(0, BACKGROUND_CHECK_BATCH);
    const outcomes: Record<string, BackgroundCheckOutcome> = {};
    for (const id of due) outcomes[id] = (await backgroundCheckInvitation({ expiresAt: invitations.get(id)!.expiresAt }, now, () => checkOne(id, now))).outcome;
    return outcomes;
  }

  return { invitations, attempts, masvStates, emails, ownerAlerts, state, addInvitation, addAttempt, run };
}

const NOW = new Date('2026-12-02T12:00:00.000Z');

describe('scheduled background check of outstanding uploads', () => {
  it('confirms a finalized upload whose browser was closed, moves the order on and emails the customer', async () => {
    const w = world();
    w.addInvitation('inv1');
    w.addAttempt('a1', 'inv1', 'PKG1');
    w.masvStates.set('PKG1', 'finalized');
    expect(await w.run(NOW)).toEqual({ inv1: 'confirmed' });
    expect(w.attempts.get('a1')!.status).toBe('verified');
    expect(w.invitations.get('inv1')).toMatchObject({ status: 'completed', orderStatus: 'files_received' });
    expect(w.emails).toEqual(['inv1']);
  });

  it('leaves uploads that are missing, still uploading or in any state other than finalized exactly as they were', async () => {
    for (const masvState of [undefined, 'new', 'uploading', 'expired', 'deleted', 'Finalized']) {
      const w = world();
      w.addInvitation('inv1');
      w.addAttempt('a1', 'inv1', 'PKG1', { status: 'reported', reportedAt: '2026-12-02T11:00:00.000Z' });
      if (masvState) w.masvStates.set('PKG1', masvState);
      expect(await w.run(NOW)).toEqual({ inv1: 'nothing_new' });
      expect(w.attempts.get('a1')!.status).toBe('reported');
      expect(w.invitations.get('inv1')).toMatchObject({ status: 'active', orderStatus: 'awaiting_file_upload' });
      expect(w.emails).toEqual([]);
    }
  });

  it('never asks MASV about failed or abandoned uploads', async () => {
    const w = world();
    w.addInvitation('inv1');
    w.addAttempt('a1', 'inv1', 'PKG1', { status: 'failed' });
    w.addAttempt('a2', 'inv1', 'PKG2', { status: 'abandoned' });
    w.masvStates.set('PKG1', 'finalized').set('PKG2', 'finalized');
    expect(await w.run(NOW)).toEqual({});
    expect(w.state.masvCalls).toBe(0);
    expect(w.invitations.get('inv1')!.orderStatus).toBe('awaiting_file_upload');
  });

  it('does nothing the second time: no second confirmation and no second email', async () => {
    const w = world();
    w.addInvitation('inv1');
    w.addAttempt('a1', 'inv1', 'PKG1');
    w.masvStates.set('PKG1', 'finalized');
    await w.run(NOW);
    const calls = w.state.masvCalls;
    expect(await w.run(new Date(NOW.getTime() + 15 * 60_000))).toEqual({});
    expect(w.state.masvCalls).toBe(calls);
    expect(w.emails).toEqual(['inv1']);
  });

  it('sends one email when two runs overlap on the same upload', async () => {
    const w = world();
    w.addInvitation('inv1');
    w.addAttempt('a1', 'inv1', 'PKG1');
    w.masvStates.set('PKG1', 'finalized');
    await Promise.all([w.run(NOW), w.run(NOW)]);
    expect(w.attempts.get('a1')!.status).toBe('verified');
    expect(w.emails).toEqual(['inv1']);
  });

  it('changes nothing while MASV is unreachable, and confirms on the next run once it is back', async () => {
    const w = world();
    w.addInvitation('inv1');
    w.addAttempt('a1', 'inv1', 'PKG1');
    w.masvStates.set('PKG1', 'finalized');
    w.state.masvDown = true;
    expect(await w.run(NOW)).toEqual({ inv1: 'masv_unavailable' });
    expect(w.attempts.get('a1')!.status).toBe('started');
    expect(w.emails).toEqual([]);
    w.state.masvDown = false;
    expect(await w.run(new Date(NOW.getTime() + 15 * 60_000))).toEqual({ inv1: 'confirmed' });
    expect(w.emails).toEqual(['inv1']);
  });

  it('checks every outstanding upload, and one that fails does not stop the others', async () => {
    const w = world();
    for (const n of [1, 2, 3, 4]) {
      w.addInvitation(`inv${n}`);
      w.addAttempt(`a${n}`, `inv${n}`, `PKG${n}`);
    }
    w.masvStates.set('PKG1', 'finalized').set('PKG2', 'finalized').set('PKG3', 'uploading').set('PKG4', 'finalized');
    w.state.recordBroken.add('inv2');
    expect(await w.run(NOW)).toEqual({ inv1: 'confirmed', inv2: 'failed', inv3: 'nothing_new', inv4: 'confirmed' });
    expect(w.emails).toEqual(['inv1', 'inv4']);
    expect(w.attempts.get('a2')!.status).toBe('started');
    w.state.recordBroken.clear();
    expect(await w.run(new Date(NOW.getTime() + 15 * 60_000))).toEqual({ inv2: 'confirmed', inv3: 'nothing_new' });
    expect(w.emails).toEqual(['inv1', 'inv4', 'inv2']);
  });

  it('confirms only the first of two finalized uploads for one order and flags the other', async () => {
    const w = world();
    w.addInvitation('inv1');
    w.addAttempt('a1', 'inv1', 'PKG1', { startedAt: '2026-12-02T09:00:00.000Z', status: 'reported', reportedAt: '2026-12-02T09:30:00.000Z' });
    w.addAttempt('a2', 'inv1', 'PKG2', { startedAt: '2026-12-02T10:00:00.000Z', status: 'reported', reportedAt: '2026-12-02T10:30:00.000Z' });
    w.masvStates.set('PKG1', 'finalized').set('PKG2', 'finalized');
    await w.run(NOW);
    expect([w.attempts.get('a1')!.status, w.attempts.get('a2')!.status]).toEqual(['verified', 'extra']);
    expect(w.emails).toEqual(['inv1']);
    expect(w.ownerAlerts).toEqual(['inv1']);
  });

  it('takes at most one batch of invitations per run', async () => {
    const w = world();
    for (let n = 0; n < BACKGROUND_CHECK_BATCH + 5; n += 1) {
      w.addInvitation(`inv${n}`);
      w.addAttempt(`a${n}`, `inv${n}`, `PKG${n}`);
    }
    expect(Object.keys(await w.run(NOW))).toHaveLength(BACKGROUND_CHECK_BATCH);
  });
});

describe('expiry and late uploads in the background check', () => {
  it('still accepts an upload started before expiry that finishes inside the 24-hour allowance', async () => {
    const w = world();
    w.addInvitation('inv1');
    w.addAttempt('a1', 'inv1', 'PKG1', { startedAt: '2026-12-15T09:00:00.000Z' });
    w.masvStates.set('PKG1', 'finalized');
    expect(await w.run(new Date('2026-12-16T09:45:00.000Z'))).toEqual({ inv1: 'confirmed' });
    expect(w.attempts.get('a1')!.status).toBe('verified');
    expect(w.emails).toEqual(['inv1']);
  });

  it('keeps an upload found after the allowance aside for the owner: no Files received, no customer email', async () => {
    const w = world();
    w.addInvitation('inv1');
    w.addAttempt('a1', 'inv1', 'PKG1', { startedAt: '2026-12-15T09:00:00.000Z' });
    w.masvStates.set('PKG1', 'finalized');
    expect(await w.run(new Date('2026-12-16T10:10:00.000Z'))).toEqual({ inv1: 'confirmed' });
    expect(w.attempts.get('a1')!.status).toBe('late');
    expect(w.invitations.get('inv1')!.orderStatus).toBe('awaiting_file_upload');
    expect(w.emails).toEqual([]);
    expect(w.ownerAlerts).toEqual(['inv1']);
  });

  it('stops checking an invitation one hour after its allowance has ended', async () => {
    expect(isWithinBackgroundCheck(EXPIRES, new Date('2026-12-16T10:59:59.000Z'))).toBe(true);
    expect(isWithinBackgroundCheck(EXPIRES, new Date('2026-12-16T11:00:00.000Z'))).toBe(false);
    const w = world();
    w.addInvitation('inv1');
    w.addAttempt('a1', 'inv1', 'PKG1');
    w.masvStates.set('PKG1', 'finalized');
    expect(await w.run(new Date('2026-12-16T11:00:00.000Z'))).toEqual({});
    expect(w.state.masvCalls).toBe(0);
    expect(w.attempts.get('a1')!.status).toBe('started');
    expect((await backgroundCheckInvitation({ expiresAt: EXPIRES }, new Date('2026-12-17T00:00:00.000Z'), async () => ({ checked: true, results: { a1: 'verified' } }))).outcome).toBe('skipped');
  });
});
