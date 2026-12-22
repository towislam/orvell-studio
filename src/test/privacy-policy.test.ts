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
    for (const provider of ['Stripe – ', 'MASV – ', 'Lovable Cloud and its underlying infrastructure providers – ', 'GoDaddy – ']) expect(text).toContain(provider);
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
    expect(text).toContain('whose AI services may involve processing outside the United Kingdom');
  });

  it('makes no claim about how Anthropic trains, stores or hosts', () => {
    expect(text).not.toMatch(/train|zero data retention|SOC 2|ISO 27001|data cent|United States/i);
  });

  it('separates direct-customer lawful basis from photographer instructions without inventing a basis', () => {
    expect(text).toContain("processing the customer's own personal data is objectively necessary");
    expect(text).toContain('does not provide a contract basis for processing other people depicted');
    expect(text).toContain('has not yet been confirmed for this draft');
    expect(text).toContain('we do not assume consent or legitimate interests applies');
    expect(text).toContain('The controller, whether the photographer or its client, is responsible');
    expect(text).toContain('not consent under data protection law and not, by itself, a lawful basis');
  });

  it('does not represent Anthropic account contracts, retention or transfer safeguards as verified', () => {
    expect(text).toContain('the intended role for Anthropic in that processing is sub-processor');
    expect(text).toContain('does not confirm that those arrangements have been verified or are in force for our account');
    expect(text).toContain("Anthropic's retention and deletion arrangements for the account and service used by ORVELL Studio have not been verified");
    expect(text).toContain('They must be confirmed before a restricted transfer takes place');
    expect(text).not.toContain('under its own terms and its data protection arrangements with us');
  });
});
