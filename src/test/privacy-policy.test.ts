import { describe, expect, it } from 'vitest';
import { privacySections } from '@/lib/privacy-policy';

const text = JSON.stringify(privacySections);

describe('Privacy Policy', () => {
  it('has all 20 sections', () => {
    expect(privacySections).toHaveLength(20);
  });

  it('keeps the 14-day retention for RAW and edited photographs', () => {
    expect(text).toContain('RAW wedding files: 14 days after final gallery delivery.');
    expect(text).toContain('Edited photographs: 14 days after final gallery delivery.');
  });

  it('names ORVELL Studio as controller with no placeholder', () => {
    expect(text).not.toMatch(/\[Insert|full legal name/i);
    expect(privacySections[0]?.blocks).toContain('**ORVELL Studio**\nEmail: hello@orvellstudio.com\nWebsite: https://orvellstudio.com');
  });

  it('never mentions AI or automated editing', () => {
    expect(text).not.toMatch(/\bAI\b|artificial intelligence|automated/i);
  });
});
