# Lovable prompt: customer AI objection (paste into Lovable as one message)

Add one database migration. Change no application code: it is already in the repository (`src/lib/ai-objection*.ts`, `src/components/ai-objection-control.tsx`, `src/lib/engine-order-feed.ts`).

1. Table `public.order_ai_objections`, append-only:
   - `id uuid primary key default gen_random_uuid()`
   - `order_id uuid not null references public.orders(id)`
   - `objected boolean not null` (true = the customer objects to AI-assisted processing; false = objection withdrawn)
   - `policy_version text not null check (policy_version ~ '^[A-Za-z0-9._-]{1,32}$')`
   - `source text not null check (source in ('customer','admin'))`
   - `actor_id uuid not null`
   - `recorded_at timestamptz not null default now()`
   - Index on `(order_id, recorded_at)`.
   - A trigger that raises on UPDATE or DELETE (same as `order_retention_events_append_only`).
   - Enable RLS. SELECT for `authenticated` only where the user is an admin (`has_role(auth.uid(),'admin')`) or owns the order (`orders.photographer_id` → `photographers.user_id = auth.uid()`). No INSERT/UPDATE/DELETE policies. `GRANT SELECT` to authenticated, `GRANT ALL` to service_role.

2. Function `public.record_ai_objection(p_order_id uuid, p_actor_id uuid, p_objected boolean, p_policy_version text) RETURNS text`, `SECURITY DEFINER`, `SET search_path = public`:
   - `'order_not_found'` if the order does not exist.
   - Source is `'admin'` if `has_role(p_actor_id,'admin')`, else `'customer'` if `p_actor_id` is the order's photographer's `user_id`, else return `'forbidden'`.
   - If the newest row for the order already has the same `objected`, return `'unchanged'` (no insert).
   - Otherwise insert the row, then `UPDATE public.orders SET updated_at = now() WHERE id = p_order_id` so the engine feed picks it up, and return `'recorded'`.
   - `REVOKE ALL ... FROM PUBLIC, anon, authenticated; GRANT EXECUTE ... TO service_role`.

3. In `public.engine_order_changes`, add to each order's JSON object:
   `'ai_objections', COALESCE((SELECT jsonb_agg(jsonb_build_object('objected', a.objected, 'recorded_at', to_char(a.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'policy_version', a.policy_version) ORDER BY a.recorded_at) FROM public.order_ai_objections a WHERE a.order_id = o.id), '[]'::jsonb)`
   Keep everything else in that function exactly as it is.

Do not change any other table, function, cron job or the daily download-link cleanup.
