import { createFileRoute, useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { Button } from '@/components/ui/button';
import { PageHeading } from '@/components/studio-layout';
import { UploadForm } from '@/components/upload-form';
import { freeTrial, isFreeTrial } from '@/lib/pricing-catalog';
import { getUploadInvitation } from '@/lib/upload-invitation.functions';

const CONTACT = 'hello@orvellstudio.com';
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' });

// A customer's personal upload page. The link in their email is the only key, so the page is kept out of
// search engines and never sends its address on to other sites.
export const Route = createFileRoute('/upload/$token')({
  loader: ({ params }) => getUploadInvitation({ data: { token: params.token.slice(0, 100) } }),
  head: () => ({
    meta: [
      { title: 'Upload Your Photographs | ORVELL Studio' },
      { name: 'description', content: 'Send your original photographs to ORVELL Studio for your order.' },
      { name: 'robots', content: 'noindex, nofollow' },
      { name: 'referrer', content: 'no-referrer' },
    ],
  }),
  component: UploadPage,
  errorComponent: UploadError,
  notFoundComponent: () => <Notice title="This upload link is not valid" description="Please use the link in your upload instructions email." />,
});

function Notice({ title, description }: { title: string; description: string }) {
  return (
    <main>
      <PageHeading eyebrow="Your upload" title={title} description={description} />
      <section className="section"><p className="section-copy">Need help? Write to us at <a className="underline" href={`mailto:${CONTACT}`}>{CONTACT}</a>, quoting your order reference.</p></section>
    </main>
  );
}

function UploadError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <main>
      <PageHeading eyebrow="Your upload" title="This page could not be loaded" description="Please try again in a moment. Your upload link has not been used up." />
      <section className="section"><Button variant="outline" className="studio-button" onClick={() => { void router.invalidate(); reset(); }}>Try Again</Button></section>
    </main>
  );
}

function UploadPage() {
  const view = Route.useLoaderData();
  const { token } = Route.useParams();
  const router = useRouter();

  if (view.state === 'invalid') return <Notice title="This upload link is not valid" description="Please use the link in your upload instructions email, opened in full." />;
  if (view.state === 'completed') return <Notice title="We have received your photographs" description={`Your upload for order ${view.orderReference} is complete. This link has now been used and cannot be used again.`} />;
  if (view.state === 'expired') return <Notice title="This upload link has expired" description={`The link for order ${view.orderReference} was valid until ${day(view.expiresAt)}. Reply to your upload instructions email and we will send you a new one.`} />;
  if (view.state === 'revoked') return <Notice title="This upload link is no longer valid" description={`The link for order ${view.orderReference} has been replaced or cancelled. Please use the most recent email from us, or write to us for a new link.`} />;
  if (!view.uploadsOpen) return <Notice title="Uploads are not available at the moment" description={`Your link for order ${view.orderReference} is still valid until ${day(view.expiresAt)}. Please try again later.`} />;

  return (
    <main>
      <PageHeading eyebrow={`Order ${view.orderReference}`} title="Upload your photographs" description={`${isFreeTrial(view.packageName) ? `Free trial: send up to ${freeTrial.uploadLimit} photographs and we edit ${view.photographs}.` : `${view.packageName} package, ${view.photographs.toLocaleString('en-GB')} edited photographs.`} This personal link is valid until ${day(view.expiresAt)} and can be used for one completed upload.`} />
      <section className="section">
        <UploadForm packageName={view.packageName} token={token} orderReference={view.orderReference} info={view.info} styleOptions={view.styleOptions} portfolioPermission={view.portfolioPermission} awaitingConfirmation={view.awaitingConfirmation} onRecheck={() => void router.invalidate()} />
      </section>
    </main>
  );
}
