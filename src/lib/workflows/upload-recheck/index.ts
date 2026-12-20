import { createWorkflow, defineSchedule, every } from '@lovable.dev/workflows-sdk';
import { z } from 'zod';
import { findOutstandingInvitations, recheckInvitationUploads } from '@/lib/upload-invitations.server';

// Every 15 minutes: asks MASV about uploads that are still open, so a customer who closed the page is not
// left waiting. It only decides which invitations to ask about; confirming and emailing are the existing
// rules in upload-invitations.server.ts, and the database lets each upload be confirmed only once.
export const uploadRecheck = createWorkflow({
  id: 'upload-recheck',
  version: 'v1',
  description: 'Checks with MASV whether customer uploads that are still open have finished, and marks the files as received when they have.',
  input: z.object({}),
}).handler(async (ctx) => {
  const invitations = await ctx.step('find-outstanding-uploads', () => findOutstandingInvitations(), {
    meta: {
      title: 'Find uploads still waiting',
      description: `Lists the upload invitations that have an upload MASV has not confirmed yet.
- Leaves out invitations whose 14 days, 24-hour allowance and one further hour have all passed.
- Takes at most 30 invitations in one run, starting with the ones checked longest ago.
- Uploads that failed, were cancelled or were already confirmed are not listed.`,
    },
  });
  for (const invitation of invitations) {
    await ctx.step(`check-upload-${invitation.id}`, () => recheckInvitationUploads(invitation.id), {
      meta: {
        title: 'Check one invitation with MASV',
        description: `Asks MASV about the open uploads of one invitation and records the ones it reports as finalized.
- The first finalized upload marks the order as Files received and sends the customer their confirmation email once.
- A second finalized upload, or one that finished after the allowance, is kept aside and the owner is emailed.
- An upload MASV does not report as finalized is left exactly as it is.
- If MASV cannot be reached or the check fails, nothing changes and the next run asks again.`,
        group: { id: 'outstanding-invitations', label: 'Outstanding invitations' },
      },
    });
  }
});

export const uploadRecheckSchedule = defineSchedule({
  id: 'upload-recheck-every-15-minutes',
  workflow: uploadRecheck,
  cadence: every({ minutes: 15 }),
  timeZone: 'UTC',
  input: {},
  overlapPolicy: 'skip',
});
