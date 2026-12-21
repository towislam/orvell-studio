import { createFileRoute, useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { PageHeading } from '@/components/studio-layout';
import { getDownloadPage, openDownloadPage } from '@/lib/download-page.functions';

const CONTACT = 'hello@orvellstudio.com';

// The customer's tracked download page, linked from the delivery email. The token in the address is the only
// key: the page is kept out of search engines and never passes its address on. Opening the page records
// nothing; the button records that the gallery was opened (never that it was downloaded) and goes to MASV.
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

  if (view.state === 'not_found') return <Notice title="This download link is not valid" description="Please use the link in your delivery email, opened in full." />;
  if (view.state === 'superseded') return <Notice title="This delivery has been replaced" description="A newer version of your photographs has been prepared. Please use the link in our most recent delivery email." />;
  if (view.state === 'expired') return <Notice title="This download link has expired" description="Write to us and we will help you receive your photographs." />;

  async function handleOpen() {
    setState('opening');
    try {
      const result = await openDownloadPage({ data: { token: token.slice(0, 64) } });
      if (result.outcome === 'redirect') {
        window.location.assign(result.url);
        return;
      }
      setState('failed');
    } catch {
      setState('failed');
    }
  }

  return (
    <main>
      <PageHeading eyebrow="Your photographs" title="Your edited photographs are ready" description="Your gallery is delivered through MASV, our secure file transfer service. The button below opens it, where you can download every photograph." />
      <section className="section">
        <Button type="button" className="studio-button" disabled={state === 'opening'} onClick={() => void handleOpen()}>{state === 'opening' ? 'Opening…' : 'Open My Gallery'}</Button>
        {state === 'failed' && <p className="section-copy mt-6" role="alert">The gallery could not be opened just now. Please try again, or write to us at <a className="underline" href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>}
      </section>
    </main>
  );
}
