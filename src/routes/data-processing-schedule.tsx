import { createFileRoute } from '@tanstack/react-router';
import { PageHeading } from '@/components/studio-layout';
import { PolicyDocument } from '@/components/policy-document';
import { pageHead } from '@/lib/studio-content';
import { dpsSections, dpsUpdated } from '@/lib/data-processing-schedule';
import { legalVersions } from '@/lib/legal-versions';

export const Route = createFileRoute('/data-processing-schedule')({
  head: () => pageHead('Data Processing Schedule', 'The data processing terms that apply when ORVELL Studio handles wedding photographs on behalf of professional photographers, including roles, security, sub-processors and retention.', '/data-processing-schedule'),
  component: DataProcessingSchedule,
});

function DataProcessingSchedule() {
  return (
    <main>
      <PageHeading eyebrow="Policies" title="Data Processing Schedule" description={`Version: ${legalVersions.dps.label} · Last updated: ${dpsUpdated}`} />
      <PolicyDocument sections={dpsSections} crossLinks={[{ phrase: 'Terms & Conditions', to: '/terms-and-conditions' }, { phrase: 'Refund & Cancellation Policy', to: '/refund-policy' }, { phrase: 'Privacy Policy', to: '/privacy-policy' }]} />
    </main>
  );
}
