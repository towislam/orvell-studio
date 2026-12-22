import { createWorkflow, daily, defineSchedule } from '@lovable.dev/workflows-sdk';
import { z } from 'zod';
import { runDownloadLinkCleanup } from '@/lib/download-link-cleanup.server';

// Once a day: erases stored download links 14 days after their delivery was sent. It only removes the
// encrypted link; orders, deliveries, customers, payments and the histories are never touched.
export const downloadLinkCleanup = createWorkflow({
  id: 'download-link-cleanup',
  version: 'v1',
  description: 'Permanently erases stored delivery download links 14 days after the delivery was sent.',
  input: z.object({}),
}).handler(async (ctx) => {
  await ctx.step('erase-expired-links', () => runDownloadLinkCleanup(), {
    retry: { maxAttempts: 3, backoff: 'exponential', baseMs: 60000 },
    meta: {
      title: 'Erase expired download links',
      description: `Erases the encrypted download link of deliveries sent more than 14 days ago.
- Only the stored link is erased. Orders, deliveries, customers, payments and the retention history stay as they are.
- A link is due only once its own delivery was sent more than 14 days ago; a delivery that was never sent is left alone.
- A successfully paid storage extension moves that date later by the months bought; a failed, cancelled or refunded extension adds nothing.
- A cancelled order keeps the same date: cancelling neither protects a link nor shortens a paid period.
- A link is kept while its order has an open dispute, an active retention hold, an unfinished refund, an unresolved correction or rejection, or a delivery email that never went out.
- Each erased link adds one internal note to its order.
- A link that is already erased is skipped, so running again changes nothing.
- Erases at most 1,000 links a day, 200 at a time, oldest first. The day's total is kept in the database, so a retry continues the same count and never starts a new one.
- If the database cannot be reached, tries again up to 3 times, then leaves the work for the next day.`,
    },
  });
});

export const downloadLinkCleanupSchedule = defineSchedule({
  id: 'download-link-cleanup-daily',
  workflow: downloadLinkCleanup,
  cadence: daily({ at: [3] }),
  timeZone: 'UTC',
  input: {},
  overlapPolicy: 'skip',
});
