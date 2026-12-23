import { describe, expect, it } from 'vitest';
import { withRejectionNotes } from '@/lib/rejection-note';

const envelope = { format: 'x', kid: 'k', payload: 'p', signature: 's' };
const rows = [{ order_id: 'a', delivery_version: '1', rejection_reason: 'GB_0001: eyes closed' }, { order_id: 'a', delivery_version: '2', rejection_reason: 'other' }];

describe('the owner\'s words travel with the rejection', () => {
  it('adds the note of that exact version and leaves the signed envelope alone', async () => {
    const out = await withRejectionNotes([{ order_id: 'a', delivery_version: '1', rejection: { envelope } }, { order_id: 'b', delivery_version: '1', approval: { envelope } }], async (ids) => { expect(ids).toEqual(['a']); return rows; });
    expect(out).toEqual([{ order_id: 'a', delivery_version: '1', rejection: { envelope, note: 'GB_0001: eyes closed' } }, { order_id: 'b', delivery_version: '1', approval: { envelope } }]);
  });
  it('asks the database nothing when there is no rejection', async () => {
    const items = [{ order_id: 'b', delivery_version: '1', approval: { envelope } }];
    expect(await withRejectionNotes(items, async () => { throw new Error('not needed'); })).toBe(items);
  });
});
