/**
 * Where a customer uploads their photographs. The portal address is the owner's own setting in the admin
 * workspace and is empty until they fill it in; nothing here talks to MASV, and no address is ever assumed.
 */
const isHttps = (value: string | null | undefined): value is string => {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value.trim()).protocol === 'https:';
  } catch {
    return false;
  }
};

/** The order's own upload link when it has one, otherwise the portal from Settings, otherwise nothing. */
export function uploadLinkFor(orderLink: string | null, portal: string | null): string | null {
  if (isHttps(orderLink)) return orderLink.trim();
  return isHttps(portal) ? portal.trim() : null;
}
