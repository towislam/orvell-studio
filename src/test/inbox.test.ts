import { describe, expect, it } from 'vitest';
import { enquiryChangeFields, folderCount, inFolder, type InboxItem } from '@/lib/inbox';

const at = '2026-12-24T04:00:00Z';
const item = (over: Partial<InboxItem> = {}): InboxItem => ({ read_at: null, archived_at: null, replies: [], ...over });

describe('admin inbox folders', () => {
  it('puts each message in the right folders', () => {
    const items = [item(), item({ read_at: at }), item({ read_at: at, replies: [{ sent_at: at }] }), item({ archived_at: at }), item({ read_at: at, replies: [{ sent_at: null }] })];
    expect((['inbox', 'unread', 'waiting', 'replied', 'archived'] as const).map((f) => folderCount(items, f))).toEqual([4, 1, 3, 1, 1]);
  });
  it('keeps archived messages out of every other folder', () => {
    const old = item({ archived_at: at });
    expect((['inbox', 'unread', 'waiting', 'replied'] as const).some((f) => inFolder(old, f))).toBe(false);
  });
  it('changes only the fields it needs', () => {
    expect(enquiryChangeFields('unread', at)).toEqual({ read_at: null });
    expect(enquiryChangeFields('archive', at)).toEqual({ archived_at: at, read_at: at });
    expect(enquiryChangeFields('restore', at)).toEqual({ archived_at: null });
  });
});
