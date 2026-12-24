import { z } from 'zod';

// Rules for answering a website enquiry from the admin workspace (pure, tested). Database and email access
// are passed in by admin-messages.functions.ts.

export const enquiryReplySchema = z.object({
  /** Made once per reply in the browser, so a second press or a retry can never send the same reply twice. */
  id: z.uuid(),
  enquiryId: z.uuid(),
  message: z.string().trim().min(1).max(5000),
});
export type EnquiryReplyInput = z.infer<typeof enquiryReplySchema>;

export interface StoredReply { enquiryId: string; message: string; sentAt: string | null }
export interface EnquiryForReply { name: string; email: string; message: string }

export interface EnquiryReplyDeps {
  loadEnquiry: (enquiryId: string) => Promise<EnquiryForReply | null>;
  loadReply: (id: string) => Promise<StoredReply | null>;
  saveReply: (reply: EnquiryReplyInput) => Promise<void>;
  send: (enquiry: EnquiryForReply, message: string, idempotencyKey: string) => Promise<'sent' | 'suppressed'>;
  markSent: (id: string) => Promise<void>;
}

export type EnquiryReplyOutcome = 'sent' | 'already_sent' | 'suppressed' | 'failed' | 'not_found';

export const enquiryReplyKey = (id: string) => `enquiry-reply-${id}`;

/** The reply is saved before it is emailed, so a failed email leaves it on the page marked as not sent. */
export async function sendEnquiryReply(deps: EnquiryReplyDeps, reply: EnquiryReplyInput): Promise<EnquiryReplyOutcome> {
  const enquiry = await deps.loadEnquiry(reply.enquiryId);
  if (!enquiry) return 'not_found';
  const stored = await deps.loadReply(reply.id);
  if (stored && stored.enquiryId !== reply.enquiryId) return 'not_found';
  if (stored?.sentAt) return 'already_sent';
  if (!stored) await deps.saveReply(reply);
  let outcome: 'sent' | 'suppressed';
  try {
    // A retry sends the words that were saved first, because the email service knows this key by them.
    outcome = await deps.send(enquiry, stored?.message ?? reply.message, enquiryReplyKey(reply.id));
  } catch {
    return 'failed';
  }
  if (outcome === 'sent') await deps.markSent(reply.id);
  return outcome;
}

export function enquiryReplyMessage(outcome: EnquiryReplyOutcome): { ok: boolean; text: string } {
  switch (outcome) {
    case 'sent': return { ok: true, text: 'Reply sent.' };
    case 'already_sent': return { ok: true, text: 'This reply was already sent.' };
    case 'suppressed': return { ok: false, text: 'Not sent: this address does not accept our emails. Please reply from your own email.' };
    case 'failed': return { ok: false, text: 'The reply is saved but the email did not go. Press Try Again.' };
    case 'not_found': return { ok: false, text: 'This enquiry could not be found. Please refresh the page.' };
  }
}
