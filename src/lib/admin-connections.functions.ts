import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { connectionStatuses } from '@/lib/connection-status';

// Reads counts and whether keys exist (never their values) for the Connections list. Administrators only.
export const getConnectionStatuses = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: isAdmin, error } = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
    if (error || isAdmin !== true) throw new Error('Forbidden');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const total = async (query: PromiseLike<{ count: number | null; error: unknown }>) => {
      const { count, error: countError } = await query;
      if (countError) throw new Error('Connection status could not be loaded.');
      return count ?? 0;
    };
    const head = { count: 'exact', head: true } as const;
    const [enquiries, paidStripeOrders, confirmationsSent, linkedPhotographers, deliveriesStaged, deliveriesDecided, deliveriesSent, uploadsConfirmed] = await Promise.all([
      total(supabaseAdmin.from('contact_submissions').select('id', head)),
      total(supabaseAdmin.from('orders').select('id', head).eq('payment_status', 'paid').not('stripe_payment_reference', 'is', null)),
      total(supabaseAdmin.from('orders').select('id', head).not('confirmation_email_sent_at', 'is', null)),
      total(supabaseAdmin.from('photographers').select('id', head).not('user_id', 'is', null)),
      total(supabaseAdmin.from('order_deliveries').select('id', head)),
      total(supabaseAdmin.from('order_deliveries').select('id', head).in('status', ['approved', 'rejected', 'dispatched', 'downloaded'])),
      total(supabaseAdmin.from('order_deliveries').select('id', head).in('status', ['dispatched', 'downloaded'])),
      total(supabaseAdmin.from('upload_attempts').select('id', head).eq('status', 'verified')),
    ]);
    const has = (name: string) => Boolean(process.env[name]);
    const { data: settings } = await supabaseAdmin.from('admin_settings').select('masv_upload_portal_url').maybeSingle();
    const { portalSubdomain } = await import('@/lib/upload-invitations');
    return connectionStatuses({
      stripeConfigured: has('STRIPE_SECRET_KEY') && has('STRIPE_WEBHOOK_SECRET'),
      emailConfigured: has('LOVABLE_API_KEY'),
      signingKeyConfigured: has('DELIVERY_SIGNING_PRIVATE_KEY'),
      engineKeyConfigured: has('ENGINE_API_SECRET'),
      uploadPortalSaved: portalSubdomain(settings?.masv_upload_portal_url) !== null,
      masvKeyConfigured: has('MASV_API_KEY'),
      uploadsConfirmed,
      enquiries, paidStripeOrders, confirmationsSent, linkedPhotographers, deliveriesStaged, deliveriesDecided, deliveriesSent,
    });
  });

// The public half of the approval signing key, for the engine's "website.approval_public_keys" setting.
// It is not secret: it can only check a decision, never make one. Administrators only.
export const getEngineApprovalKey = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: isAdmin, error } = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
    if (error || isAdmin !== true) throw new Error('Forbidden');
    const secret = process.env['DELIVERY_SIGNING_PRIVATE_KEY'];
    if (!secret) return null;
    const { approvalKeyInfo, seedFromSecret } = await import('@/lib/delivery-approval');
    return approvalKeyInfo(await seedFromSecret(secret));
  });
