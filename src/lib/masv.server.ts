// The only file that talks to MASV. Every call follows MASV's published API (developer.masv.io).
// Errors carry the step and HTTP status only: never keys, tokens or customer details.

const API = 'https://api.massive.app';

export class MasvError extends Error {
  constructor(public readonly step: string, public readonly status: number) {
    super(`MASV ${step} failed [${status}]`);
  }
}

async function call(step: string, path: string, init: RequestInit = {}): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...init.headers }, signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new MasvError(step, 0);
  }
  if (!response.ok) throw new MasvError(step, response.status);
  return response.status === 204 ? null : response.json().catch(() => null);
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const record = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {});

/** Looks a portal up by its short name. Needs no key. Null when MASV knows no such portal. */
export async function resolvePortal(subdomain: string): Promise<{ id: string; name: string; hasAccessCode: boolean } | null> {
  try {
    const portal = record(await call('portal_lookup', `/v1/subdomains/portals/${encodeURIComponent(subdomain)}`));
    const id = text(portal['id']);
    return id ? { id, name: text(portal['name']), hasAccessCode: portal['has_access_code'] === true } : null;
  } catch (error) {
    if (error instanceof MasvError && error.status === 404) return null;
    throw error;
  }
}

export type MasvFormField = { name: string; label: string; type: string; visibility: string; options: string[] };

/** The fields of the portal's own form ("custom_fields" in MASV's portal record), or an empty list when it has none. */
export async function portalFormFields(portalId: string, apiKey: string): Promise<MasvFormField[]> {
  const portal = record(await call('portal_details', `/v1/portals/${encodeURIComponent(portalId)}`, { headers: { 'X-API-KEY': apiKey } }));
  const fields = Array.isArray(portal['custom_fields']) ? portal['custom_fields'] : [];
  return fields.map(record).filter((field) => text(field['name'])).map((field) => ({
    name: text(field['name']), label: text(field['label']), type: text(field['type']), visibility: text(field['visibility']),
    options: Array.isArray(field['options']) ? field['options'].filter((option): option is string => typeof option === 'string') : [],
  }));
}

export async function submitPortalForm(portalId: string, apiKey: string, body: Record<string, { value: string }>): Promise<string> {
  const response = record(await call('form_response', `/v1/portals/${encodeURIComponent(portalId)}/form/responses`, { method: 'POST', headers: { 'X-API-KEY': apiKey }, body: JSON.stringify(body) }));
  const id = text(response['id']);
  if (!id) throw new MasvError('form_response', 502);
  return id;
}

/** Opens one package inside the portal. The token lets a browser add files to this package only. */
export async function createPortalPackage(portalId: string, input: { name: string; description: string; sender: string; formDataId: string | null; accessCode: string | null }): Promise<{ id: string; token: string }> {
  const created = record(
    await call('create_package', `/v1/portals/${encodeURIComponent(portalId)}/packages`, {
      method: 'POST',
      headers: input.accessCode ? { 'X-Access-Code': encodeURIComponent(input.accessCode) } : {},
      body: JSON.stringify({ name: input.name, description: input.description, sender: input.sender, ...(input.formDataId ? { form_data_id: input.formDataId } : {}) }),
    }),
  );
  const id = text(created['id']);
  const token = text(created['access_token']);
  if (!id || !token) throw new MasvError('create_package', 502);
  return { id, token };
}

/**
 * MASV's own record of the packages a sender put into the portal since a given time, as id -> state.
 * A package counts as complete only when its state here is "finalized".
 */
export async function portalPackageStates(portalId: string, apiKey: string, filter: { sender: string; createdAfter: string }): Promise<Map<string, string>> {
  const states = new Map<string, string>();
  for (let page = 1; page <= 4; page += 1) {
    const query = new URLSearchParams({ page: String(page), limit: '50', sender: filter.sender, created_at_start: filter.createdAfter });
    const listing = record(await call('list_packages', `/v1.1/portals/${encodeURIComponent(portalId)}/packages?${query}`, { headers: { 'X-API-KEY': apiKey } }));
    const records = Array.isArray(listing['records']) ? listing['records'].map(record) : [];
    for (const item of records) if (text(item['id'])) states.set(text(item['id']), text(item['state']));
    if (records.length < 50) break;
  }
  return states;
}
