import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

// Website enquiries stay closed to every browser. This function checks the caller's own
// admin role first, and only then reads them with server-only access.
export const listEnquiries = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: isAdmin, error: roleError } = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
    if (roleError || isAdmin !== true) throw new Error('Forbidden');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data, error } = await supabaseAdmin
      .from('contact_submissions')
      .select('id, created_at, name, business_name, email, website, service, photo_count, message')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) throw new Error('Enquiries could not be loaded.');
    return data;
  });
