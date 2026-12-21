// Rules for erasing stored download links. Pure, so they are tested without a database.
// The database routine erase_expired_download_links enforces the same 90-day floor on its own.
export const DOWNLOAD_LINK_KEEP_DAYS = 90;
export const CLEANUP_BATCH_SIZE = 200;
export const CLEANUP_MAX_BATCHES = 5;

export type CleanupBatch = { erased: number; remaining: number };

/** A link is due only when its own delivery was sent before this moment. */
export function cleanupCutoff(now: Date): Date {
  return new Date(now.getTime() - DOWNLOAD_LINK_KEEP_DAYS * 24 * 60 * 60 * 1000);
}

/** Reads the routine's answer; anything unexpected is a failure, never "nothing to do". */
export function parseCleanupBatch(value: unknown): CleanupBatch {
  if (typeof value === 'object' && value !== null) {
    const { erased, remaining } = value as Record<string, unknown>;
    if (Number.isInteger(erased) && Number.isInteger(remaining) && (erased as number) >= 0 && (remaining as number) >= 0) {
      return { erased: erased as number, remaining: remaining as number };
    }
  }
  throw new Error('download link cleanup returned an unexpected answer');
}
