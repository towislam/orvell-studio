import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { TablesUpdate } from '@/integrations/supabase/types';
import { saveErrorMessage } from '@/lib/admin-queries';

/** One place for quick order changes made from lists and boards; the database decides whether the caller may make them. */
export function useOrderUpdate(successMessage: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, changes }: { id: string; changes: TablesUpdate<'orders'> }) => {
      const { error } = await supabase.from('orders').update(changes).eq('id', id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'orders'], refetchType: 'all' });
      toast.success(successMessage);
    },
    onError: (error) => toast.error(saveErrorMessage(error)),
  });
}
