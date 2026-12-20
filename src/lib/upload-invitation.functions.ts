import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { portfolioPermissionSchema, projectInfoSchema } from '@/lib/upload-invitations';

// The customer's upload page. There is no sign-in: the personal link in the email is the key, it is checked
// on the server for every call, and nothing here returns another order's details.
const token = z.string().max(100);
const attempt = z.object({ token, attemptId: z.string().uuid() });

export const getUploadInvitation = createServerFn({ method: 'POST' })
  .inputValidator((data) => z.object({ token }).parse(data))
  .handler(async ({ data }) => {
    const { viewInvitation } = await import('@/lib/upload-invitations.server');
    return viewInvitation(data.token);
  });

export const startUploadAttempt = createServerFn({ method: 'POST' })
  .inputValidator((data) => z.object({ token, info: projectInfoSchema, portfolioPermission: portfolioPermissionSchema.optional(), fileCount: z.number().int().min(1).max(250_000), totalBytes: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) }).parse(data))
  .handler(async ({ data }) => {
    const { startAttempt } = await import('@/lib/upload-invitations.server');
    return startAttempt(data.token, data.info, { count: data.fileCount, bytes: data.totalBytes }, data.portfolioPermission);
  });

export const keepUploadAttemptAlive = createServerFn({ method: 'POST' })
  .inputValidator((data) => attempt.parse(data))
  .handler(async ({ data }) => {
    const { touchAttempt } = await import('@/lib/upload-invitations.server');
    return touchAttempt(data.token, data.attemptId);
  });

export const reportUploadFinished = createServerFn({ method: 'POST' })
  .inputValidator((data) => attempt.parse(data))
  .handler(async ({ data }) => {
    const { reportFinished } = await import('@/lib/upload-invitations.server');
    return reportFinished(data.token, data.attemptId);
  });

export const reportUploadFailed = createServerFn({ method: 'POST' })
  .inputValidator((data) => attempt.extend({ reason: z.enum(['cancelled', 'error', 'unreadable_files']) }).parse(data))
  .handler(async ({ data }) => {
    const { reportFailed } = await import('@/lib/upload-invitations.server');
    return reportFailed(data.token, data.attemptId, data.reason);
  });
