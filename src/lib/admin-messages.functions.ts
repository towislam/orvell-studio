import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { enquiryReplySchema, sendEnquiryReply } from './enquiry-reply';
import { enquiryChangeFields, enquiryChangeSchema } from './inbox';

// Website enquiries and the replies to them stay closed to every browser. These functions check the
// caller's own admin role first, and only then use server-only access.
type RoleCheck = { userId: string; supabase: { rpc: (fn: 'has_role', args: { _user_id: string; _role: 'admin' }) => PromiseLike<{ data: unknown; error: unknown }> } };

async function requireAdmin(context: RoleCheck): Promise<void> {
  const { data: isAdmin, error } = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
  if (error || isAdmin !== true) throw new Error('Forbidden');
}

export const listEnquiries = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data, error } = await supabaseAdmin
      .from('contact_submissions')
      .select('id, created_at, name, business_name, email, website, service, photo_count, message, read_at, archived_at, replies:enquiry_replies(id, message, created_at, sent_at)')
      .order('created_at', { ascending: false })
      .order('created_at', { ascending: true, referencedTable: 'enquiry_replies' })
      .limit(200);
    if (error) throw new Error('Enquiries could not be loaded.');
    return data;
  });

/** Emails an administrator's reply to the address on the enquiry. The browser never chooses the recipient. */
export const replyToEnquiry = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => enquiryReplySchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { sendTemplateEmail } = await import('@/lib/email-templates/send-email');
    const { CONTACT } = await import('@/lib/email-templates/shared');
    const outcome = await sendEnquiryReply({
      loadEnquiry: async (id) => {
        const { data: row, error } = await supabaseAdmin.from('contact_submissions').select('name, email, message').eq('id', id).maybeSingle();
        if (error) throw new Error('The enquiry could not be loaded.');
        return row;
      },
      loadReply: async (id) => {
        const { data: row, error } = await supabaseAdmin.from('enquiry_replies').select('enquiry_id, message, sent_at').eq('id', id).maybeSingle();
        if (error) throw new Error('The reply could not be loaded.');
        return row ? { enquiryId: row.enquiry_id, message: row.message, sentAt: row.sent_at } : null;
      },
      saveReply: async (reply) => {
        const { error } = await supabaseAdmin.from('enquiry_replies').insert({ id: reply.id, enquiry_id: reply.enquiryId, message: reply.message, sent_by: context.userId });
        if (error) throw new Error('The reply could not be saved.');
      },
      send: async (enquiry, message, idempotencyKey) => {
        const result = await sendTemplateEmail('enquiry-reply', enquiry.email, { templateData: { name: enquiry.name, reply: message, original: enquiry.message }, idempotencyKey, replyTo: CONTACT, essential: true });
        return result.sent ? 'sent' : 'suppressed';
      },
      markSent: async (id) => {
        const { error } = await supabaseAdmin.from('enquiry_replies').update({ sent_at: new Date().toISOString() }).eq('id', id);
        if (error) throw new Error('The reply was sent but could not be marked.');
      },
    }, data);
    console.info('[enquiry-reply]', JSON.stringify({ reply: data.id, enquiry: data.enquiryId, outcome }));
    return { outcome };
  });

/** Marks an enquiry read or unread, archives it or brings it back. Enquiries are never deleted here. */
export const updateEnquiry = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => enquiryChangeSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { error } = await supabaseAdmin.from('contact_submissions').update(enquiryChangeFields(data.change, new Date().toISOString())).eq('id', data.id);
    if (error) throw new Error('The change could not be saved.');
    return { ok: true };
  });
