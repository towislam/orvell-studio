import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AdminError, AdminHeading, AdminNotFound, ConfirmDelete, formatDate } from '@/components/admin-ui';
import { supabase } from '@/integrations/supabase/client';
import { ordersQuery, photographersQuery, saveErrorMessage, type Photographer } from '@/lib/admin-queries';

export const Route = createFileRoute('/_authenticated/admin/photographers')({
  loader: async ({ context }) => {
    await Promise.all([context.queryClient.ensureQueryData(photographersQuery()), context.queryClient.ensureQueryData(ordersQuery())]);
  },
  head: () => ({ meta: [{ title: 'Photographers | ORVELL Admin' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: Photographers,
  errorComponent: AdminError,
  notFoundComponent: AdminNotFound,
});

type Editing = { mode: 'new' } | { mode: 'edit'; photographer: Photographer } | null;

function Photographers() {
  const queryClient = useQueryClient();
  const { data: photographers } = useSuspenseQuery(photographersQuery());
  const { data: orders } = useSuspenseQuery(ordersQuery());
  const [editing, setEditing] = useState<Editing>(null);
  const orderCount = (id: string) => orders.filter((order) => order.photographer_id === id).length;

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('photographers').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['admin', 'photographers'], refetchType: 'all' }); toast.success('Photographer removed.'); },
    onError: (mutationError) => toast.error(saveErrorMessage(mutationError)),
  });

  return (
    <>
      <AdminHeading eyebrow="Clients" title="Photographers"><Button className="studio-button" onClick={() => setEditing({ mode: 'new' })}>Add Photographer</Button></AdminHeading>
      {photographers.length === 0 ? (
        <div className="admin-empty"><h2>No photographers yet.</h2><p>Add the photographers you work with to start recording their orders.</p></div>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Business</th><th>Contact</th><th>Email</th><th>Phone</th><th>Orders</th><th>Added</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {photographers.map((item) => (
                <tr key={item.id}>
                  <td>{item.business_name}</td>
                  <td>{item.name}</td>
                  <td><a href={`mailto:${item.email}`} className="admin-ref">{item.email}</a></td>
                  <td>{item.phone ?? '—'}</td>
                  <td>{orderCount(item.id)}</td>
                  <td>{formatDate(item.created_at)}</td>
                  <td className="admin-actions">
                    <Button variant="ghost" size="sm" onClick={() => setEditing({ mode: 'edit', photographer: item })}>Edit</Button>
                    <ConfirmDelete label="Remove" title={`Remove ${item.business_name}?`} description="Photographers with orders cannot be removed. This cannot be undone." onConfirm={() => remove.mutate(item.id)} disabled={remove.isPending} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog open={editing !== null} onOpenChange={(open) => { if (!open) setEditing(null); }}>
        <DialogContent className="admin-dialog">
          {editing && <PhotographerForm key={editing.mode === 'edit' ? editing.photographer.id : 'new'} editing={editing} onDone={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function PhotographerForm({ editing, onDone }: { editing: NonNullable<Editing>; onDone: () => void }) {
  const queryClient = useQueryClient();
  const current = editing.mode === 'edit' ? editing.photographer : null;
  const [error, setError] = useState('');

  const save = useMutation({
    mutationFn: async (input: { name: string; business_name: string; email: string; phone: string | null }) => {
      const result = current ? await supabase.from('photographers').update(input).eq('id', current.id) : await supabase.from('photographers').insert(input);
      if (result.error) throw result.error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin'], refetchType: 'all' });
      toast.success(current ? 'Photographer updated.' : 'Photographer added.');
      onDone();
    },
    onError: (mutationError) => setError(saveErrorMessage(mutationError)),
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key) ?? '').trim();
    const email = text('email').toLowerCase();
    if (!text('name') || !text('business_name') || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError('Please enter a name, business name and a valid email address.');
    setError('');
    save.mutate({ name: text('name'), business_name: text('business_name'), email, phone: text('phone') || null });
  }

  return (
    <>
      <DialogHeader><DialogTitle>{current ? 'Edit photographer' : 'Add photographer'}</DialogTitle><DialogDescription>Contact details are visible to administrators only.</DialogDescription></DialogHeader>
      <form className="admin-form" onSubmit={handleSubmit}>
        <div className="form-field"><label htmlFor="ph-name">Contact name</label><input id="ph-name" name="name" required maxLength={150} defaultValue={current?.name ?? ''} /></div>
        <div className="form-field"><label htmlFor="ph-business">Business name</label><input id="ph-business" name="business_name" required maxLength={200} defaultValue={current?.business_name ?? ''} /></div>
        <div className="form-field"><label htmlFor="ph-email">Email</label><input id="ph-email" name="email" type="email" required maxLength={254} defaultValue={current?.email ?? ''} /></div>
        <div className="form-field"><label htmlFor="ph-phone">Phone</label><input id="ph-phone" name="phone" type="tel" maxLength={40} placeholder="Optional" defaultValue={current?.phone ?? ''} /></div>
        {error && <p className="form-wide text-sm text-destructive" role="alert">{error}</p>}
        <div className="form-wide"><Button type="submit" className="studio-button" disabled={save.isPending}>{save.isPending ? 'Saving…' : current ? 'Save Changes' : 'Add Photographer'}</Button></div>
      </form>
    </>
  );
}
