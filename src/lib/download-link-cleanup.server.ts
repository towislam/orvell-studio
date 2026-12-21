import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { CLEANUP_BATCH_SIZE, CLEANUP_MAX_BATCHES, cleanupCutoff, parseCleanupBatch, type CleanupBatch } from '@/lib/download-link-cleanup';

// Erases one batch of download links whose delivery was sent more than 90 days ago. The selection, the
// erasure and the audit note happen together in the database, so a retry never repeats or half-does one.
// Logs carry counts and an error code only: never a link, a ciphertext or a key.
export async function eraseExpiredDownloadLinks(now = new Date()): Promise<CleanupBatch> {
  const { data, error } = await supabaseAdmin.rpc('erase_expired_download_links', { p_cutoff: cleanupCutoff(now).toISOString(), p_limit: CLEANUP_BATCH_SIZE });
  if (error) {
    console.error(JSON.stringify({ event: 'download_link_cleanup', outcome: 'failed', code: error.code ?? 'unknown' }));
    throw new Error(`download link cleanup failed: ${error.code ?? 'unknown'}`);
  }
  const batch = parseCleanupBatch(data);
  console.log(JSON.stringify({ event: 'download_link_cleanup', outcome: 'ok', erased: batch.erased, remaining: batch.remaining }));
  return batch;
}

/** One day's work: batches until nothing expired remains, or the daily cap is reached. Safe to repeat. */
export async function runDownloadLinkCleanup(): Promise<CleanupBatch> {
  let erased = 0;
  let remaining = 0;
  for (let batch = 0; batch < CLEANUP_MAX_BATCHES; batch += 1) {
    const result = await eraseExpiredDownloadLinks();
    erased += result.erased;
    remaining = result.remaining;
    if (remaining === 0) break;
  }
  return { erased, remaining };
}
