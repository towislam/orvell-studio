import { createFileRoute, Link, Outlet, redirect, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Camera, CircleAlert, ChartNoAxesColumn, CreditCard, Images, LayoutDashboard, MessageSquare, Package, Settings, ShoppingBag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Toaster } from '@/components/ui/sonner';
import { AdminError } from '@/components/admin-ui';
import { supabase } from '@/integrations/supabase/client';
import { enquiriesQuery } from '@/lib/admin-queries';
import { folderCount } from '@/lib/inbox';

// The role is checked on the server before any admin page loads. The database rules
// still decide what data is returned, so this gate is never the only protection.
export const Route = createFileRoute('/_authenticated/admin')({
  beforeLoad: async ({ context }) => {
    const { data, error } = await supabase.rpc('has_role', { _user_id: context.user.id, _role: 'admin' });
    if (error) throw error;
    if (data !== true) throw redirect({ to: '/account' });
  },
  head: () => ({ meta: [{ title: 'Admin | ORVELL Studio' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: AdminLayout,
  errorComponent: AdminError,
});

const sections = [
  { to: '/admin', label: 'Overview', icon: LayoutDashboard, exact: true },
  { to: '/admin/orders', label: 'Orders', icon: ShoppingBag, exact: false },
  { to: '/admin/photographers', label: 'Photographers', icon: Camera, exact: false },
  { to: '/admin/packages', label: 'Packages', icon: Package, exact: false },
  { to: '/admin/payments', label: 'Payments', icon: CreditCard, exact: false },
  { to: '/admin/payment-exceptions', label: 'Payment Exceptions', icon: CircleAlert, exact: false },
  { to: '/admin/projects', label: 'Photo Projects', icon: Images, exact: false },
  { to: '/admin/transfers', label: 'File Transfers', icon: ArrowLeftRight, exact: false },
  { to: '/admin/messages', label: 'Messages', icon: MessageSquare, exact: false },
  { to: '/admin/analytics', label: 'Analytics', icon: ChartNoAxesColumn, exact: false },
  { to: '/admin/settings', label: 'Settings', icon: Settings, exact: false },
] as const;

function AdminLayout() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: enquiries } = useQuery({ ...enquiriesQuery(), refetchInterval: 60_000 });
  const unread = folderCount(enquiries ?? [], 'unread');

  async function handleSignOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await navigate({ to: '/auth', replace: true });
  }

  return (
    <div className="admin-shell">
      <aside className="admin-side">
        <Link to="/admin" className="wordmark admin-wordmark" aria-label="ORVELL Studio admin overview"><span className="wordmark-main">ORVELL</span><span className="wordmark-sub">A D M I N</span></Link>
        <nav aria-label="Admin navigation" className="admin-nav">
          {sections.map((item) => (
            <Link key={item.to} to={item.to} activeOptions={{ exact: item.exact, includeSearch: false }} activeProps={{ 'aria-current': 'page' }}><item.icon aria-hidden="true" />{item.label}{item.to === '/admin/messages' && unread > 0 && <span className="admin-nav-count" aria-label={`${unread} unread`}>{unread}</span>}</Link>
          ))}
        </nav>
        <div className="admin-side-foot">
          <p className="admin-user" title={user.email ?? ''}>{user.email}</p>
          <Link to="/" className="admin-side-link">View website</Link>
          <Button variant="outline" size="sm" onClick={handleSignOut}>Sign Out</Button>
        </div>
      </aside>
      <main className="admin-main"><Outlet /></main>
      <Toaster />
    </div>
  );
}
