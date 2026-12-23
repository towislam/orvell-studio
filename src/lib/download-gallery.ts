import { isMasvDownloadUrl } from '@/lib/download-link';

/**
 * The customer's gallery on the ORVELL page: MASV only stores and sends the files. This module runs on the server
 * with the opened MASV link. The browser is given file names, sizes and ids, and one short-lived file address when
 * a download starts; never the MASV link, its secret or the package token.
 */

const API = 'https://api.massive.app/v1';
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export type GalleryFile = { id: string; name: string; size: number };
export type Gallery = {
  folders: { name: string; files: GalleryFile[] }[];
  count: number;
  size: number;
  /** Ready-made archives with every photograph; null when MASV has not made one. */
  zip: { mac: string | null; windows: string | null };
};
type Package = { id: string; token: string };
type Fetch = typeof fetch;
type LinkAnswer = { package_id?: unknown; package_token?: unknown } | null;
type FileRow = { id?: unknown; kind?: unknown; name?: unknown; path?: unknown; size?: unknown; virus_detected?: unknown } | null;

export class GalleryError extends Error {}

async function call(path: string, fetcher: Fetch, token?: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetcher(`${API}${path}`, { headers: token ? { 'X-Package-Token': token } : {}, signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new GalleryError('unreachable');
  }
  if (!response.ok) throw new GalleryError(`status_${response.status}`);
  return response.json().catch(() => { throw new GalleryError('unreadable'); });
}

async function resolvePackage(masvUrl: string, fetcher: Fetch): Promise<Package> {
  if (!isMasvDownloadUrl(masvUrl)) throw new GalleryError('link');
  const url = new URL(masvUrl);
  const linkId = url.pathname.split('/').filter(Boolean).pop() ?? '';
  const secret = url.searchParams.get('secret');
  if (!ID.test(linkId) || !secret) throw new GalleryError('link');
  const data = await call(`/links/${linkId}?secret=${encodeURIComponent(secret)}`, fetcher) as LinkAnswer;
  const id = data?.package_id;
  const token = data?.package_token;
  if (typeof id !== 'string' || !ID.test(id) || typeof token !== 'string' || !token) throw new GalleryError('package');
  return { id, token };
}

/** The folder a photograph is in: the last part of its path, without the file's own name. */
function folderOf(path: unknown, name: string): string {
  const parts = typeof path === 'string' ? path.split('/').filter((part) => part && part !== '.') : [];
  if (parts[parts.length - 1] === name) parts.pop();
  return parts.pop() ?? 'Photographs';
}

async function listFiles(pkg: Package, fetcher: Fetch): Promise<Gallery> {
  const data = await call(`/packages/${pkg.id}/files`, fetcher, pkg.token);
  if (!Array.isArray(data)) throw new GalleryError('list');
  const folders = new Map<string, GalleryFile[]>();
  const gallery: Gallery = { folders: [], count: 0, size: 0, zip: { mac: null, windows: null } };
  for (const row of data as FileRow[]) {
    if (typeof row?.id !== 'string' || !ID.test(row.id) || typeof row.name !== 'string' || row.virus_detected === true) continue;
    if (row.kind === 'zip_mac') gallery.zip.mac = row.id;
    else if (row.kind === 'zip_windows') gallery.zip.windows = row.id;
    else {
      const file = { id: row.id, name: row.name, size: typeof row.size === 'number' ? row.size : 0 };
      const folder = folderOf(row.path, row.name);
      folders.set(folder, [...(folders.get(folder) ?? []), file]);
      gallery.count += 1;
      gallery.size += file.size;
    }
  }
  if (!gallery.count) throw new GalleryError('empty');
  gallery.folders = [...folders].sort(([a], [b]) => a.localeCompare(b)).map(([name, files]) => ({ name, files: files.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })) }));
  return gallery;
}

export async function loadGallery(masvUrl: string, fetcher: Fetch = fetch): Promise<Gallery> {
  return listFiles(await resolvePackage(masvUrl, fetcher), fetcher);
}

/** One short-lived address, asked for when the customer starts that download. */
export async function galleryFileUrl(masvUrl: string, fileId: string, fetcher: Fetch = fetch): Promise<string> {
  if (!ID.test(fileId)) throw new GalleryError('file');
  const pkg = await resolvePackage(masvUrl, fetcher);
  const data = await call(`/packages/${pkg.id}/files/${fileId}/download`, fetcher, pkg.token) as { url?: unknown } | null;
  const url = data?.url;
  if (typeof url !== 'string' || !url.startsWith('https://')) throw new GalleryError('address');
  return url;
}
