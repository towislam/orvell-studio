import { describe, expect, it } from 'vitest';
import { dpsSections } from '@/lib/data-processing-schedule';

const text = JSON.stringify(dpsSections);
const titles = dpsSections.map((section) => section.title);

describe('Data Processing Schedule', () => {
  it('covers every part a processor agreement needs', () => {
    expect(titles).toEqual([
      'Introduction and Status', 'Roles of the Parties', 'Details of the Processing', 'Categories of Personal Data and Data Subjects',
      'Processing Instructions', "The Photographer's Responsibilities", 'Confidentiality', 'Security', 'AI-Assisted Processing', 'Sub-Processors',
      'International Transfers', 'Personal Data Breaches', 'Assistance with Requests and Regulatory Obligations', 'Retention, Return and Deletion',
      'Audit and Compliance', 'Liability and Governing Law', 'Versions and Changes', 'Contact',
    ]);
  });

  it('does not give every customer the same roles, and leaves direct customers out', () => {
    expect(text).toContain('They are not the same in every customer relationship.');
    expect(text).toContain('ORVELL Studio acts as a sub-processor.');
    expect(text).toContain('This Schedule does not apply to individuals and couples who purchase our services directly');
  });

  it('names Anthropic as a sub-processor used only where authorised, with the RAW safeguard and human approval', () => {
    expect(text).toContain('AI-assisted post-production support (Claude), only where it is authorised for the order.');
    expect(text).toContain('Original RAW files are not sent to Anthropic through our production workflow.');
    expect(text).toContain('Every gallery is checked and approved by the owner of ORVELL Studio before delivery.');
  });

  it('keeps the 14-day retention and invents no guarantees, placeholders or company status', () => {
    expect(text).toContain('for 14 days, or for a longer period where a paid storage extension has been agreed');
    expect(text).not.toMatch(/\[Insert|train|zero data retention|SOC 2|ISO 27001|data cent|for this draft|\bLtd\b|72 hours/i);
  });

  it('requires current recorded acceptance, not payment, silence or objection withdrawal, for AI instructions', () => {
    expect(text).toContain('An order or payment alone is not a record of acceptance of this Schedule');
    expect(text).toContain('acceptance of the current versions of the Terms & Conditions, Privacy Policy and this Schedule has been recorded for that order');
    expect(text).toContain('there is no active AI-processing objection for that order');
    expect(text).toContain('using the checkout facts held by Stripe');
    expect(text).toContain('Missing, incomplete or non-current acceptance, or the absence of an objection alone, does not authorise Anthropic processing');
    expect(text).toContain('Withdrawing an objection does not, on its own, authorise it');
    expect(text).not.toContain('unless the Photographer objects for the order concerned');
  });

  it('keeps lawful basis and verified provider arrangements as separate preconditions', () => {
    expect(text).toContain('not consent under data protection law and not, by itself, a lawful basis');
    expect(text).toContain('The controller must establish the lawful basis');
    expect(text).toContain('Further project instructions do not override these requirements');
    expect(text).toContain('We do not send Photographer Personal Data to Anthropic until we have confirmed that these terms apply to our account and have completed our assessment of the international transfer');
    expect(text).toContain('are deleted from Anthropic\'s systems within 30 days, except where Anthropic keeps them for longer');
    expect(text).toContain('This is a requirement, not a statement that every provider arrangement has already been verified');
    expect(text).toContain('only after we have completed our own assessment of that transfer; acceptance of this Schedule does not replace that requirement');
  });
});
