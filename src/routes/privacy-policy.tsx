import { createFileRoute } from '@tanstack/react-router';
import { PageHeading } from '@/components/studio-layout';
import { PolicyDocument } from '@/components/policy-document';
import { pageHead } from '@/lib/studio-content';
import { privacySections, privacyUpdated } from '@/lib/privacy-policy';

export const Route = createFileRoute('/privacy-policy')({
  head: () => pageHead('Privacy Policy', 'How ORVELL Studio collects, uses, stores and protects personal information, including photography files, payments, retention periods and your data protection rights.'),
  component: PrivacyPolicy,
});

function PrivacyPolicy() {
  return (
    <main>
      <PageHeading eyebrow="Policies" title="Privacy Policy" description={`Last updated: ${privacyUpdated}`} />
      <PolicyDocument sections={privacySections} />
    </main>
  );
}
