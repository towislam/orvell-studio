import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';

// Public: the token is the only key. Answers never say which order or customer a token belongs to.
const tokenInput = z.object({ token: z.string().max(64) });

export const getDownloadPage = createServerFn({ method: 'POST' })
  .inputValidator((data) => tokenInput.parse(data))
  .handler(async ({ data }) => {
    const { describeDownloadAccess } = await import('@/lib/download-access');
    const { createDownloadAccessDeps } = await import('@/lib/download-access.server');
    return { state: await describeDownloadAccess(data.token, createDownloadAccessDeps(), new Date()) };
  });

export const openDownloadPage = createServerFn({ method: 'POST' })
  .inputValidator((data) => tokenInput.parse(data))
  .handler(async ({ data }) => {
    const { openDownloadAccess } = await import('@/lib/download-access');
    const { createDownloadAccessDeps } = await import('@/lib/download-access.server');
    const result = await openDownloadAccess(data.token, createDownloadAccessDeps(), new Date());
    console.info('[download-page]', JSON.stringify({ outcome: result.outcome, reason: result.outcome === 'unavailable' ? result.reason : undefined }));
    return result;
  });
