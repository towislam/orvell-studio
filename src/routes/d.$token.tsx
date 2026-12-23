import { createFileRoute, useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { PageHeading } from '@/components/studio-layout';
import type { Gallery } from '@/lib/download-gallery';
import { getDownloadPage, openDownloadPage, startDownload } from '@/lib/download-page.functions';

const CONTACT = 'hello@orvellstudio.com';

// The customer's tracked download page, linked from the delivery email. The token in the address is the only
// key: the page is kept out of search engines and never passes its address on. Opening the page records
// nothing; the button records that the gallery was opened (never that it was downloaded) and lists the photographs
// here. MASV stores and sends the files in the background; the customer stays on this page.
export const Route = createFileRoute('/d/$token')({
  loader: ({ params }) => getDownloadPage({ data: { token: params.token.slice(0, 64) } }),
  head: () => ({
    meta: [
      { title: 'Your Edited Photographs | ORVELL Studio' },
      { name: 'description', content: 'Download your edited photographs from ORVELL Studio.' },
      { name: 'robots', content: 'noindex, nofollow' },
      { name: 'referrer', content: 'no-referrer' },
    ],
  }),
  component: DownloadPage,
  errorComponent: DownloadError,
  notFoundComponent: () => <Notice title="This download link is not valid" description="Please use the link in your delivery email." />,
});

function Notice({ title, description }: { title: string; description: string }) {
  return (
    <main>
      <PageHeading eyebrow="Your photographs" title={title} description={description} />
      <section className="section"><p className="section-copy">Need help? Write to us at <a className="underline" href={`mailto:${CONTACT}`}>{CONTACT}</a>, quoting your order reference.</p></section>
    </main>
  );
}

function DownloadError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <main>
      <PageHeading eyebrow="Your photographs" title="This page could not be loaded" description="Please try again in a moment." />
      <section className="section"><Button variant="outline" className="studio-button" onClick={() => { void router.invalidate(); reset(); }}>Try Again</Button></section>
    </main>
  );
}

function DownloadPage() {
  const view = Route.useLoaderData();
  const { token } = Route.useParams();
  const [state, setState] = useState<'idle' | 'opening' | 'failed'>('idle');
  const [gallery, setGallery] = useState<Gallery | null>(null);
  const [download, setDownload] = useState<{ id: string; state: 'starting' | 'started' | 'failed' } | null>(null);

  if (view.state === 'not_found') return <Notice title="This download link is not valid" description="Please use the link in your delivery email, opened in full." />;
  if (view.state === 'superseded') return <Notice title="This delivery has been replaced" description="A newer version of your photographs has been prepared. Please use the link in our most recent delivery email." />;
  if (view.state === 'expired') return <Notice title="This download link has expired" description="Write to us and we will help you receive your photographs." />;

  async function handleOpen() {
    setState('opening');
    try {
      const result = await openDownloadPage({ data: { token: token.slice(0, 64) } });
      if (result.outcome === 'gallery') {
        setGallery(result.gallery);
        setState('idle');
        return;
      }
      setState('failed');
    } catch {
      setState('failed');
    }
  }

  async function handleDownload(fileId: string) {
    setDownload({ id: fileId, state: 'starting' });
    try {
      const { url } = await startDownload({ data: { token: token.slice(0, 64), fileId } });
      if (!url) throw new Error('no address');
      window.location.assign(url);
      setDownload({ id: fileId, state: 'started' });
    } catch {
      setDownload({ id: fileId, state: 'failed' });
    }
  }

  if (!gallery) {
    return (
      <main>
        <PageHeading eyebrow="Your photographs" title="Your edited photographs are ready" description="Open your gallery to download every photograph, together or one by one." />
        <section className="section">
          <Button type="button" className="studio-button" disabled={state === 'opening'} onClick={() => void handleOpen()}>{state === 'opening' ? 'Opening…' : 'Open My Gallery'}</Button>
          {state === 'failed' && <p className="section-copy mt-6" role="alert">The gallery could not be opened just now. Please try again, or write to us at <a className="underline" href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>}
        </section>
      </main>
    );
  }

  const zip = /Windows/i.test(navigator.userAgent) ? gallery.zip.windows ?? gallery.zip.mac : gallery.zip.mac ?? gallery.zip.windows;
  const busy = download?.state === 'starting';
  return (
    <main>
      <PageHeading eyebrow="Your photographs" title="Your gallery" description={`${gallery.count} edited photographs, ${fileSize(gallery.size)} in total.`} />
      <section className="section">
        {zip && (
          <>
            <Button type="button" className="studio-button" disabled={busy} onClick={() => void handleDownload(zip)}>{busy && download?.id === zip ? 'Starting…' : 'Download All Photographs'}</Button>
            <p className="section-copy mt-4">Everything arrives as one zip file. Best on a computer with enough free space. On a phone, open a folder below and choose the photographs you want.</p>
          </>
        )}
        <div aria-live="polite">
          {download?.state === 'started' && <p className="section-copy mt-4">Your download has started. You can follow it in your browser&apos;s downloads.</p>}
          {download?.state === 'failed' && <p className="section-copy mt-4" role="alert">That download could not be started. Please try again, or write to us at <a className="underline" href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>}
        </div>
        <div className="mt-10 space-y-4">
          {gallery.folders.map((folder) => (
            <details key={folder.name} className="border p-4">
              <summary className="cursor-pointer">{folder.name} ({folder.files.length})</summary>
              <ul className="mt-4 divide-y">
                {folder.files.map((file) => (
                  <li key={file.id} className="flex items-center justify-between gap-4 py-2">
                    <span className="min-w-0 truncate text-sm">{file.name} <span className="opacity-70">{fileSize(file.size)}</span></span>
                    <Button type="button" variant="outline" size="sm" disabled={busy} aria-label={`Download ${file.name}`} onClick={() => void handleDownload(file.id)}>{busy && download?.id === file.id ? 'Starting…' : 'Download'}</Button>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      </section>
    </main>
  );
}

function fileSize(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(0.1, bytes / 1e6).toFixed(1)} MB`;
}
