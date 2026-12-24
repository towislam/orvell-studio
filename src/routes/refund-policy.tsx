import { createFileRoute } from '@tanstack/react-router';
import { PageHeading } from '@/components/studio-layout';
import { PolicyDocument } from '@/components/policy-document';
import { pageHead } from '@/lib/studio-content';
import { refundPolicySections, refundPolicyUpdated } from '@/lib/refund-policy';

export const Route = createFileRoute('/refund-policy')({
  head: () => pageHead('Refund & Cancellation Policy', 'How ORVELL Studio handles cancellations, refund requests and corrections for wedding photography post-production packages.', '/refund-policy'),
  component: RefundPolicy,
});

function RefundPolicy() {
  return (
    <main>
      <PageHeading eyebrow="Policies" title="Refund & Cancellation Policy" description={`Last updated: ${refundPolicyUpdated}`} />
      <PolicyDocument sections={refundPolicySections} crossLinks={[{ phrase: 'Terms & Conditions', to: '/terms-and-conditions' }]} />
    </main>
  );
}
