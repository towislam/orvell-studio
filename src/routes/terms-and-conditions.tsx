import { createFileRoute } from '@tanstack/react-router';
import { PageHeading } from '@/components/studio-layout';
import { PolicyDocument } from '@/components/policy-document';
import { pageHead } from '@/lib/studio-content';
import { termsSections, termsUpdated } from '@/lib/terms-and-conditions';

export const Route = createFileRoute('/terms-and-conditions')({
  head: () => pageHead('Terms & Conditions', 'The terms that apply to ORVELL Studio wedding photography post-production packages: orders, payment, file submission, delivery, cancellations and your rights.'),
  component: TermsAndConditions,
});

function TermsAndConditions() {
  return (
    <main>
      <PageHeading eyebrow="Policies" title="Terms & Conditions" description={`Last updated: ${termsUpdated}`} />
      <PolicyDocument sections={termsSections} crossLinks={[{ phrase: 'Refund & Cancellation Policy', to: '/refund-policy' }, { phrase: 'Privacy Policy', to: '/privacy-policy' }]} />
    </main>
  );
}
