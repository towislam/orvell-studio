import { describe, expect, it } from 'vitest';
import { galleryFileUrl, loadGallery } from '@/lib/download-gallery';

const LINK = 'https://get.massive.io/LINK01?secret=very-secret';
const FILES = [
  { id: 'F10', kind: 'file', name: 'Photo 10.jpg', path: 'The Event', size: 20 },
  { id: 'F2', kind: 'file', name: 'Photo 2.jpg', path: 'Gallery/The Event/Photo 2.jpg', size: 10 },
  { id: 'F3', kind: 'file', name: 'Photo 3.jpg', path: 'Groom & Bride', size: 5 },
  { id: 'BAD', kind: 'file', name: 'x.jpg', path: 'The Event', size: 1, virus_detected: true },
  { id: 'ZM', kind: 'zip_mac', name: 'mac.zip' },
];

function masv(overrides: Record<string, unknown> = {}) {
  const calls: { url: string; token: string | undefined }[] = [];
  const answers: Record<string, unknown> = {
    '/v1/links/LINK01?secret=very-secret': { package_id: 'PKG', package_token: 'package-token' },
    '/v1/packages/PKG/files': FILES,
    '/v1/packages/PKG/files/F2/download': { method: 'GET', url: 'https://storage.example/F2' },
    ...overrides,
  };
  const fetcher = (async (url: string, init?: RequestInit) => {
    calls.push({ url, token: (init?.headers as Record<string, string>)?.['X-Package-Token'] });
    const body = answers[url.replace('https://api.massive.app', '')];
    return new Response(JSON.stringify(body ?? null), { status: body === undefined ? 404 : 200 });
  }) as typeof fetch;
  return { fetcher, calls };
}

describe('gallery on the ORVELL page', () => {
  it('lists the photographs by folder, in number order, without infected files', async () => {
    const gallery = await loadGallery(LINK, masv().fetcher);
    expect(gallery.folders.map((f) => [f.name, f.files.map((x) => x.id)])).toEqual([['Groom & Bride', ['F3']], ['The Event', ['F2', 'F10']]]);
    expect(gallery).toMatchObject({ count: 3, size: 35, zip: { mac: 'ZM', windows: null } });
  });

  it('never passes the link secret or the package token to the browser', async () => {
    const text = JSON.stringify(await loadGallery(LINK, masv().fetcher));
    expect(text).not.toMatch(/very-secret|package-token|LINK01|PKG/);
  });

  it('asks for one file address with the package token', async () => {
    const { fetcher, calls } = masv();
    expect(await galleryFileUrl(LINK, 'F2', fetcher)).toBe('https://storage.example/F2');
    expect(calls[1]).toEqual({ url: 'https://api.massive.app/v1/packages/PKG/files/F2/download', token: 'package-token' });
  });

  it('refuses odd file ids, other hosts, unsafe addresses and empty galleries', async () => {
    await expect(galleryFileUrl(LINK, '../x', masv().fetcher)).rejects.toThrow('file');
    await expect(loadGallery('https://evil.example/LINK01?secret=s', masv().fetcher)).rejects.toThrow('link');
    await expect(galleryFileUrl(LINK, 'F2', masv({ '/v1/packages/PKG/files/F2/download': { url: 'http://x' } }).fetcher)).rejects.toThrow('address');
    await expect(loadGallery(LINK, masv({ '/v1/packages/PKG/files': [] }).fetcher)).rejects.toThrow('empty');
    await expect(loadGallery(LINK, masv({ '/v1/links/LINK01?secret=very-secret': undefined }).fetcher)).rejects.toThrow('status_404');
  });
});
