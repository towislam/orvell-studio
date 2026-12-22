// Rules for erasing stored download links. Pure, so they are tested without a database.
// The database routine erase_expired_download_links enforces the 14-day floor, the daily limit and the
// protection rules on its own; these values only shape how the website asks.
export const DOWNLOAD_LINK_KEEP_DAYS = 14;   // must match the database floor (see docs/lovable-retention-14-day-links.md)
export const CLEANUP_BATCH_SIZE = 200;
export const CLEANUP_MAX_BATCHES = 5;
export const CLEANUP_DAILY_LIMIT = CLEANUP_BATCH_SIZE * CLEANUP_MAX_BATCHES;

/** One batch's answer. runTotal is the day's running total, kept in the database across retries. */
export type CleanupBatch = { erased: number; remaining: number; protected: number; runDay: string; runTotal: number; limitReached: boolean };

/** A link is due only when its own delivery was sent before this moment. */
export function cleanupCutoff(now: Date): Date {
  return new Date(now.getTime() - DOWNLOAD_LINK_KEEP_DAYS * 24 * 60 * 60 * 1000);
}

const count = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

/** Reads the routine's answer; anything unexpected is a failure, never "nothing to do". */
export function parseCleanupBatch(value: unknown): CleanupBatch {
  if (typeof value === 'object' && value !== null) {
    const row = value as Record<string, unknown>;
    const { erased, remaining, run_day: runDay, run_total: runTotal, limit_reached: limitReached } = row;
    const kept = row['protected'];
    if (count(erased) && count(remaining) && count(kept) && count(runTotal) && runTotal <= CLEANUP_DAILY_LIMIT
      && typeof runDay === 'string' && typeof limitReached === 'boolean') {
      return { erased, remaining, protected: kept, runDay, runTotal, limitReached };
    }
  }
  throw new Error('download link cleanup returned an unexpected answer');
}

/** One day's work: batches until nothing is due, the day's limit is reached, or five batches are done.
 *  Starting again after a failure is safe: the day's total lives in the database, not here. */
export async function runCleanupBatches(eraseBatch: () => Promise<CleanupBatch>): Promise<CleanupBatch> {
  let last = await eraseBatch();
  let erased = last.erased;
  for (let batch = 1; batch < CLEANUP_MAX_BATCHES && last.remaining > 0 && !last.limitReached; batch += 1) {
    last = await eraseBatch();
    erased += last.erased;
  }
  return { ...last, erased };
}
