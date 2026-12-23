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

/** The gallery button: records the open and lists the photographs. The MASV link stays on the server. */
export const openDownloadPage = createServerFn({ method: 'POST' })
  .inputValidator((data) => tokenInput.parse(data))
  .handler(async ({ data }) => {
    const { openDownloadAccess } = await import('@/lib/download-access');
    const { createDownloadAccessDeps } = await import('@/lib/download-access.server');
    const { GalleryError, loadGallery } = await import('@/lib/download-gallery');
    const access = await openDownloadAccess(data.token, createDownloadAccessDeps(), new Date());
    if (access.outcome !== 'open') {
      console.info('[download-page]', JSON.stringify({ outcome: access.outcome, reason: access.outcome === 'unavailable' ? access.reason : undefined }));
      return { outcome: 'failed' as const };
    }
    try {
      const gallery = await loadGallery(access.url);
      console.info('[download-page]', JSON.stringify({ outcome: 'gallery', files: gallery.count }));
      return { outcome: 'gallery' as const, gallery };
    } catch (error) {
      console.error('[download-page]', JSON.stringify({ outcome: 'gallery_failed', reason: error instanceof GalleryError ? error.message : 'unknown' }));
      return { outcome: 'failed' as const };
    }
  });

/** One download: access is checked again, then MASV gives a short-lived address for that file only. */
export const startDownload = createServerFn({ method: 'POST' })
  .inputValidator((data) => tokenInput.extend({ fileId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) }).parse(data))
  .handler(async ({ data }) => {
    const { openDownloadAccess } = await import('@/lib/download-access');
    const { createDownloadAccessDeps } = await import('@/lib/download-access.server');
    const { GalleryError, galleryFileUrl } = await import('@/lib/download-gallery');
    const access = await openDownloadAccess(data.token, createDownloadAccessDeps(), new Date(), false);
    if (access.outcome !== 'open') return { url: null };
    try {
      return { url: await galleryFileUrl(access.url, data.fileId) };
    } catch (error) {
      console.error('[download-page]', JSON.stringify({ outcome: 'file_failed', reason: error instanceof GalleryError ? error.message : 'unknown' }));
      return { url: null };
    }
  });
