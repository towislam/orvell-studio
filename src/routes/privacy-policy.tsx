import { createFileRoute } from '@tanstack/react-router';
import { PageHeading } from '@/components/studio-layout';
import { PolicyDocument } from '@/components/policy-document';
import { pageHead } from '@/lib/studio-content';
import { privacySections, privacyUpdated } from '@/lib/privacy-policy';
import { legalVersions } from '@/lib/legal-versions';

export const Route = createFileRoute('/privacy-policy')({
  head: () => pageHead('Privacy Policy', 'How ORVELL Studio collects, uses, stores and protects personal information, including photography files, payments, retention periods and your data protection rights.', '/privacy-policy'),
  component: PrivacyPolicy,
});

function PrivacyPolicy() {
  return (
    <main>
      <PageHeading eyebrow="Policies" title="Privacy Policy" description={`Version: ${legalVersions.privacy.label} · Last updated: ${privacyUpdated}`} />
      <PolicyDocument sections={privacySections} crossLinks={[{ phrase: 'Terms & Conditions', to: '/terms-and-conditions' }, { phrase: 'Data Processing Schedule', to: '/data-processing-schedule' }]} />
    </main>
  );
}
