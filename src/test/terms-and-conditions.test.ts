import { describe, expect, it } from 'vitest';
import { termsSections } from '@/lib/terms-and-conditions';

describe('Terms & Conditions', () => {
  it('has all 21 sections', () => {
    expect(termsSections).toHaveLength(21);
  });

  it('lists the five approved packages with their quantities and prices', () => {
    const table = termsSections[2]?.blocks.find((block) => typeof block !== 'string' && 'rows' in block);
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
