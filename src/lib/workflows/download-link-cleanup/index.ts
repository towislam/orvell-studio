import { createWorkflow, daily, defineSchedule } from '@lovable.dev/workflows-sdk';
import { z } from 'zod';
import { CLEANUP_MAX_BATCHES } from '@/lib/download-link-cleanup';
import { eraseExpiredDownloadLinks } from '@/lib/download-link-cleanup.server';

// Once a day: erases stored download links 90 days after their delivery was sent. It only removes the
// encrypted link; orders, deliveries, customers, payments and the histories are never touched.
export const downloadLinkCleanup = createWorkflow({
  id: 'download-link-cleanup',
  version: 'v1',
  description: 'Permanently erases stored delivery download links 90 days after the delivery was sent.',
  input: z.object({}),
}).handler(async (ctx) => {
  for (let batch = 1; batch <= CLEANUP_MAX_BATCHES; batch += 1) {
    const result = await ctx.step(`erase-expired-links-${batch}`, () => eraseExpiredDownloadLinks(), {
      retry: { maxAttempts: 3, backoff: 'exponential', baseMs: 60000 },
      meta: {
        title: 'Erase expired download links',
        description: `Erases the encrypted download link of deliveries sent more than 90 days ago, up to 200 at a time.
- Only the stored link is erased. Orders, deliveries, customers, payments and the retention history stay as they are.
- A link is judged only by the date its own delivery was sent; a delivery that was never sent is left alone.
- Each erased link adds one internal note to its order.
- A link that is already erased is skipped, so running again changes nothing.
- If the database cannot be reached, tries again up to 3 times, then leaves the work for the next day.
- Repeats, up to 5 times in one run, while expired links remain.`,
        group: { id: 'cleanup-batches', label: 'Cleanup batches' },
      },
    });
    if (result.remaining === 0) break;
  }
});

export const downloadLinkCleanupSchedule = defineSchedule({
  id: 'download-link-cleanup-daily',
  workflow: downloadLinkCleanup,
  cadence: daily({ at: [3] }),
  timeZone: 'UTC',
  input: {},
  overlapPolicy: 'skip',
});
