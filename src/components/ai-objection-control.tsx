import { useServerFn } from '@tanstack/react-start';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { formatDate } from '@/components/admin-ui';
import { getAiObjection, setAiObjection } from '@/lib/ai-objection.functions';

/** The customer's right to object to AI-assisted processing for one order. Takes effect on the engine's next sync. */
export function AiObjectionControl({ orderId }: { orderId: string }) {
  const getFn = useServerFn(getAiObjection);
  const setFn = useServerFn(setAiObjection);
  const qc = useQueryClient();
  const key = ['ai-objection', orderId];
  const query = useQuery({ queryKey: key, queryFn: () => getFn({ data: { orderId } }) });
  const change = useMutation({
    mutationFn: (objected: boolean) => setFn({ data: { orderId, objected } }),
    onSuccess: async (_r, objected) => { await qc.invalidateQueries({ queryKey: key }); toast.success(objected ? 'Objection recorded. No AI-assisted processing will be used for this order.' : 'Objection withdrawn.'); },
    onError: (e: Error) => toast.error(e.message),
  });
  if (!query.data) return null;
  const { objected, recordedAt } = query.data;
  return (
    <div className="admin-gap" aria-label="AI-assisted processing">
      <p className="admin-muted">
        {objected
          ? `You have objected to AI-assisted processing for this order${recordedAt ? ` (since ${formatDate(recordedAt)})` : ''}. Your photographs are edited without it.`
          : 'AI-assisted culling and editing may be used for this order, as described in our Privacy Policy. You can object at any time before editing finishes.'}
      </p>
      <Button type="button" variant="outline" className="studio-button" disabled={change.isPending} onClick={() => change.mutate(!objected)}>
        {objected ? 'Withdraw my objection' : 'Object to AI-assisted processing'}
      </Button>
    </div>
  );
}
