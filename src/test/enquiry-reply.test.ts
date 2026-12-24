import { render } from '@react-email/render';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { TEMPLATES } from '@/lib/email-templates/registry';
import { enquiryReplySchema, sendEnquiryReply, type EnquiryReplyDeps, type StoredReply } from '@/lib/enquiry-reply';

const reply = { id: '11111111-1111-4111-8111-111111111111', enquiryId: '22222222-2222-4222-8222-222222222222', message: 'Thank you.' };

function setup(send: EnquiryReplyDeps['send'] = async () => 'sent') {
  const stored = new Map<string, StoredReply>();
  const sent: { to: string; message: string; key: string }[] = [];
  const deps: EnquiryReplyDeps = {
    loadEnquiry: async (id) => (id === reply.enquiryId ? { name: 'Emma', email: 'emma@example.com', message: 'Hello' } : null),
    loadReply: async (id) => stored.get(id) ?? null,
    saveReply: async (r) => { stored.set(r.id, { enquiryId: r.enquiryId, message: r.message, sentAt: null }); },
    send: async (enquiry, message, key) => { const outcome = await send(enquiry, message, key); if (outcome === 'sent') sent.push({ to: enquiry.email, message, key }); return outcome; },
    markSent: async (id) => { stored.set(id, { ...stored.get(id)!, sentAt: '2026-12-24T04:00:00Z' }); },
  };
  return { deps, stored, sent };
}

describe('replying to an enquiry', () => {
  it('saves, emails the address on the enquiry, and never sends twice', async () => {
    const { deps, stored, sent } = setup();
    expect(await sendEnquiryReply(deps, reply)).toBe('sent');
    expect(await sendEnquiryReply(deps, reply)).toBe('already_sent');
    expect(sent).toEqual([{ to: 'emma@example.com', message: 'Thank you.', key: `enquiry-reply-${reply.id}` }]);
    expect(stored.get(reply.id)?.sentAt).not.toBeNull();
  });

  it('keeps a failed reply so it can be tried again with the same words', async () => {
    let fail = true;
    const { deps, stored, sent } = setup(async () => { if (fail) throw new Error('down'); return 'sent'; });
    expect(await sendEnquiryReply(deps, reply)).toBe('failed');
    expect(stored.get(reply.id)?.sentAt).toBeNull();
    fail = false;
    expect(await sendEnquiryReply(deps, { ...reply, message: 'Changed' })).toBe('sent');
    expect(sent[0]?.message).toBe('Thank you.');
  });

  it('refuses unknown enquiries, a reply id from another enquiry, and leaves blocked addresses unsent', async () => {
    const { deps, stored, sent } = setup();
    const other = '33333333-3333-4333-8333-333333333333';
    expect(await sendEnquiryReply(deps, { ...reply, enquiryId: other })).toBe('not_found');
    stored.set(reply.id, { enquiryId: other, message: 'x', sentAt: null });
    expect(await sendEnquiryReply(deps, reply)).toBe('not_found');
    expect(sent).toHaveLength(0);
    const blocked = setup(async () => 'suppressed');
    expect(await sendEnquiryReply(blocked.deps, reply)).toBe('suppressed');
    expect(blocked.stored.get(reply.id)?.sentAt).toBeNull();
  });

  it('ignores an address sent by the browser and refuses empty replies', () => {
    expect(enquiryReplySchema.parse({ ...reply, email: 'x@example.com' })).toEqual(reply);
    expect(enquiryReplySchema.safeParse({ ...reply, message: '  ' }).success).toBe(false);
  });
});

describe('enquiry emails', () => {
  it('sends the notification to the studio with a one-line subject and escaped text', async () => {
    const template = TEMPLATES['new-enquiry-admin']!;
    const data = { ...template.previewData, name: 'Emma\r\nBcc: x', message: '<script>alert(1)</script>' };
    expect(template.to).toBe('hello@orvellstudio.com');
    expect((template.subject as (d: object) => string)(data)).toBe('New message from Emma Bcc: x');
    const html = await render(createElement(template.component, data));
    expect(html).not.toContain('<script>');
    expect(html).toContain('https://orvellstudio.com/admin/messages');
  });

  it('writes the reply to the customer with their own message below', async () => {
    const template = TEMPLATES['enquiry-reply']!;
    expect(template.to).toBeUndefined();
    const text = await render(createElement(template.component, template.previewData), { plainText: true });
    expect(text).toContain('Thank you for your message.');
    expect(text).toContain('how long a gallery of 800');
  });
});
