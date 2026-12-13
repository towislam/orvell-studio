// The public address visitors use. Emailed account links must open here, because
// Lovable preview addresses are private and ask for a Lovable login instead.
export const PUBLIC_SITE_ORIGIN = 'https://orvellstudio.com';

const PREVIEW_SUFFIXES = ['.lovable.app', '.gpt-eng.com', '.gptengineer.run'];
const LIVE_PREVIEW_SUFFIXES = ['.lovableproject.com', '.lovableproject-dev.com'];
const PREVIEW_LABEL = /^(?:(?:id-preview|preview)(?:-[a-z0-9]+)?--.+|live--[0-9a-f-]{36}(?:-thr[_-][a-z0-9]+)?|project--[0-9a-f-]{36}-dev)$/;

export function isPreviewHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (LIVE_PREVIEW_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;
  if (!PREVIEW_SUFFIXES.some((suffix) => host.endsWith(suffix))) return false;
  return PREVIEW_LABEL.test(host.split('.')[0] ?? '');
}

/** Origin to put in emailed links: the public site when the request starts in a private preview. */
export function emailLinkOrigin(currentOrigin: string): string {
  try {
    return isPreviewHost(new URL(currentOrigin).hostname) ? PUBLIC_SITE_ORIGIN : currentOrigin;
  } catch {
    return PUBLIC_SITE_ORIGIN;
  }
}
