type NoteRow = { order_id: string; delivery_version: string; rejection_reason: string | null };
type Item = { order_id?: unknown; delivery_version?: unknown; rejection?: unknown };

/** Adds what the owner wrote in the Reject box beside the signed rejection. The note only tells the Mac mini which
 *  photos to correct: it is not part of the signature and can never approve or send anything. */
export async function withRejectionNotes(items: unknown[], load: (orderIds: string[]) => Promise<NoteRow[]>): Promise<unknown[]> {
  const rejected = (items as Item[]).filter((item) => item && typeof item === 'object' && item.rejection && typeof item.rejection === 'object');
  if (rejected.length === 0) return items;
  const rows = await load([...new Set(rejected.map((item) => String(item.order_id)))]);
  const notes = new Map(rows.map((row) => [`${row.order_id} ${row.delivery_version}`, row.rejection_reason]));
  return (items as Item[]).map((item) => {
    const note = rejected.includes(item) ? notes.get(`${String(item.order_id)} ${String(item.delivery_version)}`) : null;
    return note ? { ...item, rejection: { ...(item.rejection as object), note } } : item;
  });
}
