import { describe, expect, it } from 'vitest';
import { termsSections } from '@/lib/terms-and-conditions';

describe('Terms & Conditions', () => {
  it('has all 22 sections, with Business Identity second', () => {
    expect(termsSections).toHaveLength(22);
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

  it('never mentions AI or automated editing', () => {
    expect(JSON.stringify(termsSections)).not.toMatch(/\bAI\b|artificial intelligence|automated/i);
  });
});
