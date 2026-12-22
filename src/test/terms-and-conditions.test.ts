import { describe, expect, it } from 'vitest';
import { termsSections } from '@/lib/terms-and-conditions';

describe('Terms & Conditions', () => {
  it('has all 23 sections, with Business Identity second', () => {
    expect(termsSections).toHaveLength(23);
    expect(termsSections[1]?.title).toBe('Business Identity');
    expect(JSON.stringify(termsSections[1])).toContain('Tow Islam trading as ORVELL Studio');
    expect(JSON.stringify(termsSections)).not.toMatch(/\b(Ltd|Limited company registered|registered company)\b/i);
  });

  it('lists the five approved packages with their quantities and prices', () => {
    const table = termsSections[3]?.blocks.find((block) => typeof block !== 'string' && 'rows' in block);
    expect(table).toMatchObject({ rows: [
      ['Essential', '300', '£120'],
      ['Classic', '500', '£200'],
      ['Signature', '800', '£320'],
      ['Premium', '1,000', '£400'],
      ['Ultimate', '1,500', '£600'],
    ] });
  });

  it('discloses AI-assisted post-production with human approval, authorisation and the RAW safeguard', () => {
    const text = JSON.stringify(termsSections);
    expect(termsSections[7]?.title).toBe('AI-Assisted Post-Production');
    expect(text).toContain('This includes Claude, an AI model provided by Anthropic.');
    expect(text).toContain('AI-assisted technology does not independently approve a final gallery or authorise its delivery.');
    expect(text).toContain('AI-assisted processing is subject to customer authorisation');
    expect(text).toContain('Original RAW files are not sent to Anthropic through our production workflow.');
    expect(text).toContain('Withdrawing an objection does not, on its own, authorise AI-assisted processing.');
    expect(text).toContain('our Data Processing Schedule forms part of these Terms & Conditions');
  });

  it('makes no claim about how Anthropic trains, stores or hosts', () => {
    expect(JSON.stringify(termsSections)).not.toMatch(/train|zero data retention|SOC 2|ISO 27001|data cent/i);
  });

  it('requires recorded order authorisation without calling acceptance data protection consent', () => {
    const ai = JSON.stringify(termsSections[7]);
    expect(ai).toContain('has been recorded for that order through our checkout acceptance mechanism');
    expect(ai).toContain('not consent under data protection law and not, by itself, a lawful basis');
    expect(ai).toContain('must be satisfied before photographs or project information are sent to Anthropic');
  });
});
