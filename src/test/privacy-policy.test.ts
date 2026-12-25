import { describe, expect, it } from 'vitest';
import { privacySections } from '@/lib/privacy-policy';

const text = JSON.stringify(privacySections);

describe('Privacy Policy', () => {
  it('has all 22 sections', () => {
    expect(privacySections).toHaveLength(22);
  });

  it('keeps the 14-day retention for RAW and edited photographs', () => {
    expect(text).toContain('RAW wedding files: 14 days after final gallery delivery.');
    expect(text).toContain('Edited photographs: 14 days after final gallery delivery.');
  });

  it('names Tow Islam, trading as ORVELL Studio, as controller with no placeholder', () => {
    expect(text).not.toMatch(/\[Insert|full legal name/i);
    expect(privacySections[0]?.blocks).toContain('**Tow Islam, trading as ORVELL Studio**\nCannon Street Road, London, E1 2LJ, United Kingdom\nEmail: hello@orvellstudio.com\nWebsite: https://orvellstudio.com');
  });

  it('offers a paid extension before the period ends and confirms the revised deletion date', () => {
    expect(text).toContain('Extension requests must be made before the original 14-day retention period expires.');
    expect(text).toContain('We will confirm the revised deletion date to the customer.');
  });

  it('explains B2B roles without fixing ORVELL Studio as always processor or controller, and does not replace a DPA', () => {
    expect(text).toContain('ORVELL Studio may act as a data processor');
    expect(text).toContain('The precise roles depend on the nature of the processing.');
    expect(text).toContain('This Privacy Policy does not replace a DPA.');
  });

  it('names the service providers actually used and keeps the Stripe and MASV links', () => {
    for (const provider of ['Stripe – ', 'MASV – ', 'Lovable Cloud and its underlying infrastructure providers – ', 'GoDaddy – ', 'Telegram – ']) expect(text).toContain(provider);
    expect(text).toContain('https://stripe.com/privacy');
    expect(text).toContain('https://massive.io/privacy-policy/');
    expect(text).toContain('https://ico.org.uk/');
  });

  it('discloses Anthropic, what is sent, objections and human review', () => {
    expect(privacySections[7]?.title).toBe('AI-Assisted Processing');
    expect(text).toContain('Anthropic – AI-assisted post-production support (Claude), where authorised.');
    expect(text).toContain('JPEG copies of submitted photographs that we are permitted to process in this way.');
    expect(text).toContain('Original RAW files are not sent to Anthropic through our production workflow.');
    expect(text).toContain('You can object to AI-assisted processing of your order at any time before editing finishes');
    expect(text).toContain('Withdrawing an objection does not, on its own, authorise AI-assisted processing.');
    expect(text).toContain('Every gallery is checked and approved by the owner of ORVELL Studio before delivery.');
    expect(text).toContain('Our Anthropic workspace is located in the United States');
  });

  it('states only what Anthropic publishes and the owner confirmed, and claims no certification', () => {
    expect(text).toContain("Anthropic's Commercial Terms of Service state that Anthropic may not train its models on content submitted through its commercial services.");
    expect(text).toContain('are deleted from Anthropic\'s systems within 30 days, except where Anthropic keeps them for longer');
    expect(text).toContain('we do not promise that Anthropic deletes its copies within our 14 days');
    expect(text).not.toMatch(/zero data retention|SOC 2|ISO 27001|data cent|GDPR compliant|fully compliant/i);
  });

  it('states the lawful basis for outside AI on direct orders and keeps photographer orders on instructions', () => {
    expect(text).toContain('For direct customers, ORVELL Studio acts as controller for AI-assisted processing. Our lawful basis is legitimate interests');
    expect(text).toContain('We do not rely on consent, or on our contract with the customer, for this processing.');
    expect(text).toContain('giving particular weight to children');
    expect(text).toContain('Close-up sections, which may include faces, may be sent at full detail.');
    expect(text).not.toContain("direct customers' orders are completed without external AI processing");
    expect(text).toContain('The controller, whether the photographer or its client, is responsible');
    expect(text).toContain('not consent under data protection law and not, by itself, a lawful basis');
  });

  it('describes Anthropic by its published terms without claiming verification, and keeps the transfer precondition', () => {
    expect(text).toContain('the contracting entity for customers in the United Kingdom is Anthropic Ireland, Limited');
    expect(text).toContain("Anthropic's role in that processing is sub-processor");
    expect(text).toContain('until we have confirmed that these terms apply to our account and have completed our assessment of the international transfer');
    expect(text).toContain('It is not a statement that Anthropic\'s service, or our use of it, has been independently audited or certified.');
    expect(text).toContain('only after we have completed our own assessment of that transfer; acceptance of our legal documents does not replace that requirement');
    expect(text).not.toMatch(/for this draft|under its own terms and its data protection arrangements with us/);
  });
});
