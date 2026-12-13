import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { PageHeading } from '@/components/studio-layout';
import { supabase } from '@/integrations/supabase/client';

export const Route = createFileRoute('/_authenticated/admin')({
  head: () => ({ meta: [{ title: 'Administration | ORVELL Studio' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: Admin,
});

function Admin() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // The role is read from the server; data access itself is enforced by database rules, not this screen.
  const admin = useQuery({
    queryKey: ['is-admin', user.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('has_role', { _user_id: user.id, _role: 'admin' });
      if (error) throw error;
      return data === true;
    },
  });

  async function handleSignOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await navigate({ to: '/auth', replace: true });
  }

  const status = admin.isPending
    ? 'Checking your access…'
    : admin.isError
      ? 'Your access could not be checked. Please reload the page.'
      : admin.data
        ? 'Administrator access confirmed.'
        : 'This account does not have administrator access.';

  return (
    <main>
      <PageHeading eyebrow="Private area" title="Administration" description={`Signed in as ${user.email ?? 'unknown account'}.`} />
      <section className="section">
        <p className="section-copy" role="status">{status}</p>
        <Button variant="outline" className="studio-button mt-8" onClick={handleSignOut}>Sign Out</Button>
      </section>
    </main>
  );
}
