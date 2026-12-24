import { z } from 'zod';

// Which folder a website enquiry belongs to in the admin inbox (pure, tested).
export const inboxFolders = ['inbox', 'unread', 'waiting', 'replied', 'archived'] as const;
export type InboxFolder = (typeof inboxFolders)[number];
export const inboxFolderLabels: Record<InboxFolder, string> = { inbox: 'All', unread: 'Unread', waiting: 'To reply', replied: 'Replied', archived: 'Archived' };
export const inboxEmptyText: Record<InboxFolder, string> = {
  inbox: 'Messages from the website contact form will appear here.',
  unread: 'You have read everything.',
  waiting: 'Nobody is waiting for a reply.',
  replied: 'Messages you have answered will appear here.',
  archived: 'Messages you archive will appear here.',
};

export interface InboxItem { read_at: string | null; archived_at: string | null; replies: { sent_at: string | null }[] }

export const isReplied = (item: InboxItem) => item.replies.some((reply) => reply.sent_at !== null);

export function inFolder(item: InboxItem, folder: InboxFolder): boolean {
  if (folder === 'archived') return item.archived_at !== null;
  if (item.archived_at !== null) return false;
  if (folder === 'unread') return item.read_at === null;
  if (folder === 'waiting') return !isReplied(item);
  if (folder === 'replied') return isReplied(item);
  return true;
}

export const folderCount = (items: InboxItem[], folder: InboxFolder) => items.filter((item) => inFolder(item, folder)).length;

export const enquiryChangeSchema = z.object({ id: z.uuid(), change: z.enum(['read', 'unread', 'archive', 'restore']) });
export type EnquiryChange = z.infer<typeof enquiryChangeSchema>;

/** The stored fields for one change. Nothing here deletes a message. */
export function enquiryChangeFields(change: EnquiryChange['change'], now: string): { read_at?: string | null; archived_at?: string | null } {
  switch (change) {
    case 'read': return { read_at: now };
    case 'unread': return { read_at: null };
    case 'archive': return { archived_at: now, read_at: now };
    case 'restore': return { archived_at: null };
  }
}
