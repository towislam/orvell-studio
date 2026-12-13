// The owner's approved Refund & Cancellation Policy, word for word. A string is a paragraph, an array is a bulleted list.
export const refundPolicyUpdated = '13 December 2026';
export const refundPolicyEmail = 'hello@orvellstudio.com';
export const refundPolicySite = 'https://orvellstudio.com';

export type PolicyBlock = string | readonly string[];
export const refundPolicySections: readonly { title: string; blocks: readonly PolicyBlock[] }[] = [
  { title: 'About this policy', blocks: [
    'ORVELL Studio provides professional wedding photography post-production services to photographers and photography studios.',
    'This policy explains how cancellations, refund requests and service-related issues are handled.',
    'By purchasing a package from ORVELL Studio, the customer agrees to this policy alongside our Terms & Conditions.',
  ] },
  { title: 'Payment policy', blocks: [
    'All packages must be paid in full before editing work begins.',
    'Payment is processed securely through Stripe. An order is considered confirmed once payment has been successfully received.',
  ] },
  { title: 'Cancellation before editing begins', blocks: [
    'If a customer requests cancellation before ORVELL Studio has started any editing or culling work, they are entitled to a full refund.',
    `Cancellation requests must be submitted by email to: ${refundPolicyEmail}`,
  ] },
  { title: 'Cancellation after editing has started', blocks: [
    'If a customer requests cancellation after work has commenced, ORVELL Studio will assess the amount of work completed.',
    'A refund may be issued after deducting a reasonable amount corresponding to the work already performed and any other reasonable, directly attributable costs that cannot be recovered.',
    'The customer will be informed of the proposed calculation before the refund is processed.',
  ] },
  { title: 'Cancellation after editing is completed', blocks: [
    'If the editing work has been completed but the final gallery has not yet been delivered, cancellation requests will be assessed individually.',
    'Any refund will take into account the work completed, the agreed service and any outstanding obligations.',
    'A full refund is not automatically available once the agreed work has been completed.',
  ] },
  { title: 'After final delivery', blocks: [
    'Once the completed gallery has been delivered through MASV, refunds are not normally available simply because the customer changes their mind or no longer requires the service.',
    'However, if the delivered work does not meet the agreed requirements, customers should contact us so that the issue can be investigated and an appropriate resolution considered.',
  ] },
  { title: 'Editing quality and corrections', blocks: [
    'Customer satisfaction and professional editing standards are important to ORVELL Studio.',
    'If a customer identifies an issue with the delivered gallery, they should contact us within 7 calendar days of delivery.',
    'Please include:',
    ['Order reference.', 'Description of the issue.', 'Relevant example images, where applicable.'],
    'Where an issue results from ORVELL Studio not following the agreed editing instructions or an identifiable editing error, we will review the matter and, where appropriate, provide reasonable corrections without additional charge.',
    'This does not cover new creative preferences or changes to the original editing brief submitted after work has been completed. Additional work may be quoted separately.',
  ] },
  { title: 'Duplicate payments', blocks: [
    'If a customer accidentally makes a duplicate payment for the same order, the duplicate payment will be refunded in full once verified.',
  ] },
  { title: 'If ORVELL Studio cannot complete an order', blocks: [
    'If ORVELL Studio is unable to complete an order, the customer will be informed as soon as reasonably possible.',
    'Where the service cannot be completed, an appropriate refund will be provided for the work not performed, taking account of the circumstances and any work already completed.',
  ] },
  { title: 'Refund processing', blocks: [
    'Approved refunds will normally be returned to the original payment method.',
    'We aim to initiate approved refunds within 5–10 business days. The time taken for the funds to appear in the customer’s account may depend on their bank or payment provider.',
  ] },
  { title: 'How to request a refund', blocks: [
    'All cancellation and refund requests should be sent to:',
    `Email: ${refundPolicyEmail}`,
    'Please include your order reference, business name and reason for the request.',
    'We aim to respond within 2 business days.',
  ] },
  { title: 'Statutory rights', blocks: [
    'Nothing in this policy excludes or limits any rights or remedies that cannot legally be excluded or limited under applicable law.',
  ] },
  { title: 'Contact', blocks: [
    'ORVELL Studio',
    `Email: ${refundPolicyEmail}`,
    `Website: ${refundPolicySite}`,
  ] },
];
