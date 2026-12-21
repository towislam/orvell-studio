import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { formatDate } from '@/components/admin-ui';
import { getTermsAcceptance } from '@/lib/admin-retention.functions';

const reasonLabels: Record<string, string> = {
  no_terms_consent: 'the Terms checkbox was not accepted at checkout',
  missing_order_type: 'the checkout did not say whether this is a photographer or direct order',
  no_acceptance_time: 'Stripe gave no acceptance time',
  link_versions_missing: 'the Payment Link does not name the document versions',
  version_not_current: 'the Payment Link names an older document version',
  dps_not_published: 'the Data Processing Schedule has not been published yet',
};

/** Which legal documents the customer accepted for this order, read only. Marketing permission is shown elsewhere and is unrelated. */
export function TermsAcceptancePanel({ orderId }: { orderId: string }) {
  const loadFn = useServerFn(getTermsAcceptance);
  const query = useQuery({ queryKey: ['admin', 'terms-acceptance', orderId], queryFn: () => loadFn({ data: { orderId } }) });
  if (!query.data) return null;
  const a = query.data;
  const lastRejected = a.events.find((event) => event.outcome === 'rejected');
  return (
    <section className="admin-panel" aria-labelledby="acceptance-heading">
      <h2 id="acceptance-heading">Terms acceptance</h2>
      {a.acceptedAt ? (
        <ul className="admin-connections">
          <li>Order type: {a.orderType === 'photographer' ? 'Wedding photographer' : 'Direct customer'}</li>
          <li>Terms &amp; Conditions: {a.termsVersion}</li>
          <li>Privacy Policy: {a.privacyVersion}</li>
          {a.dpsVersion && <li>Data Processing Schedule: {a.dpsVersion}</li>}
          <li>Accepted: {formatDate(a.acceptedAt, true)}</li>
        </ul>
      ) : (
        <p className="admin-muted">Terms acceptance missing{lastRejected?.reject_reason ? `: ${reasonLabels[lastRejected.reject_reason] ?? lastRejected.reject_reason}` : ''}. The production engine keeps this order on our own computers only.</p>
      )}
    </section>
  );
}
