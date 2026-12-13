import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { PageHeading } from '@/components/studio-layout';
import { supabase } from '@/integrations/supabase/client';

export const Route = createFileRoute('/_authenticated/no-access')({
  head: () => ({ meta: [{ title: 'No Access | ORVELL Studio' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: NoAccess,
});

function NoAccess() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  async function handleSignOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await navigate({ to: '/auth', replace: true });
  }
  return (
    <main>
      <PageHeading eyebrow="Private area" title="No administrator access" description={`${user.email ?? 'This account'} does not have administrator access.`} />
      <section className="section"><Button variant="outline" className="studio-button" onClick={handleSignOut}>Sign Out</Button></section>
    </main>
  );
}
