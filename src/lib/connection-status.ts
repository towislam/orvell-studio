// What the Connections list says, decided from recorded facts rather than from settings alone.
// Active: seen working with a real record. Ready: built and set up, not yet seen with a real record.
// Pending: something is missing, and the detail says what.

export type ConnectionState = 'Active' | 'Ready' | 'Pending';
export type Connection = { name: string; state: ConnectionState; detail: string };

export type ConnectionFacts = {
  stripeConfigured: boolean;
  emailConfigured: boolean;
  signingKeyConfigured: boolean;
  engineKeyConfigured: boolean;
  enquiries: number;
  paidStripeOrders: number;
  confirmationsSent: number;
  linkedPhotographers: number;
  deliveriesStaged: number;
  deliveriesDecided: number;
  deliveriesSent: number;
  uploadPortalSaved: boolean;
  masvKeyConfigured: boolean;
  uploadsConfirmed: number;
};

/** True since 19 December 2026: the website reproduces every value in the engine's website_contract.json (see src/test/engine-contract.test.ts). */
export const ENGINE_CONTRACT_MATCHED = true;

const seen = (count: number, active: string, ready: string): Pick<Connection, 'state' | 'detail'> => (count > 0 ? { state: 'Active', detail: active } : { state: 'Ready', detail: ready });

export function connectionStatuses(facts: ConnectionFacts, engineContractMatched = ENGINE_CONTRACT_MATCHED): Connection[] {
  const engine: Pick<Connection, 'state' | 'detail'> =
    facts.deliveriesStaged > 0 && facts.engineKeyConfigured && engineContractMatched
      ? { state: 'Active', detail: 'The production engine has handed in at least one finished delivery.' }
      : !engineContractMatched
        ? { state: 'Pending', detail: 'The website does not yet use the engine’s request format, so the Mac mini cannot connect. The engine’s contract files are needed.' }
        : !facts.engineKeyConfigured
          ? { state: 'Pending', detail: 'The engine’s shared key has not been added to the website.' }
          : { state: 'Ready', detail: 'Set up; the engine has not handed in a delivery yet.' };

  return [
    { name: 'Database and sign-in', state: 'Active', detail: 'This page was loaded through them just now.' },
    { name: 'Website enquiry form', ...seen(facts.enquiries, 'Enquiries are saved and shown under Messages.', 'Built; no enquiry has been received yet.') },
    {
      name: 'Stripe payment recording',
      ...(facts.stripeConfigured ? seen(facts.paidStripeOrders, 'Paid Stripe checkouts have created orders automatically.', 'Set up and checked with signed test requests; no paid order has been recorded yet.') : { state: 'Pending' as const, detail: 'The Stripe keys are missing on the website.' }),
    },
    {
      name: 'Order emails',
      ...(facts.emailConfigured ? seen(facts.confirmationsSent, 'Customer confirmations have been sent for recorded orders.', 'Set up and test sends succeeded; no order confirmation is on record yet.') : { state: 'Pending' as const, detail: 'Email sending is not set up.' }),
    },
    { name: 'Photographer accounts', ...seen(facts.linkedPhotographers, 'Photographers have accounts and can see their own orders.', 'An account is created after a photographer’s first paid order; none exists yet.') },
    {
      name: 'Owner QC and delivery approval',
      ...(facts.signingKeyConfigured ? seen(facts.deliveriesDecided, 'You have approved or rejected at least one delivery.', 'Approve and Reject are built; no delivery has reached you yet.') : { state: 'Pending' as const, detail: 'The approval signing key is missing.' }),
    },
    { name: 'Mac mini production engine', ...engine },
    {
      name: 'MASV customer uploads',
      ...(facts.uploadsConfirmed > 0
        ? { state: 'Active' as const, detail: 'MASV has confirmed completed customer uploads made through personal invitations.' }
        : !facts.uploadPortalSaved
          ? { state: 'Pending' as const, detail: 'The upload invitations are built, but no MASV portal address is saved in Settings, so none are sent.' }
          : !facts.masvKeyConfigured
            ? { state: 'Pending' as const, detail: 'The MASV key is missing, so completed uploads cannot be confirmed and no invitations are sent.' }
            : { state: 'Ready' as const, detail: 'Portal address and key are set; MASV has not confirmed a customer upload yet.' }),
    },
    {
      name: 'MASV deliveries',
      ...(facts.deliveriesSent > 0
        ? { state: 'Active' as const, detail: 'The production engine has reported deliveries sent through MASV.' }
        : { state: 'Pending' as const, detail: 'No delivery has been reported as sent; this depends on the Mac mini production engine.' }),
    },
  ];
}
