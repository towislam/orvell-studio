# Lovable prompt: 14-day download links (database part)

**Status:** prepared 22 December 2026. Not applied. Database changes go through Lovable (do not hand-write
`drizzle/migrations`). Apply this **before** merging the website PR "14-day download links", because the
website's daily cleanup asks for a 14-day cutoff and the current database refuses anything under 90 days.

Owner policy (22 December 2026): customer project photographs are kept for 14 days after the latest successful
delivery, or until the end of a paid storage extension. The download link must not outlive the files.

## Prompt to paste into Lovable

> Create one new migration that changes the download-link retention period from 90 days to 14 days. Change
> nothing else.
>
> 1. Replace `public.download_link_expiry(p_order_id uuid, p_dispatched_at timestamptz)` so it returns
>    `p_dispatched_at + interval '14 days' + make_interval(months => public.paid_storage_months(p_order_id))`.
>    Keep the same signature, `SECURITY INVOKER`, `search_path = public`, and grants (service_role only).
> 2. In `public.erase_expired_download_links(p_cutoff timestamptz, p_limit integer)`, change the safety floor
>    from 90 days to 14 days: refuse when `p_cutoff IS NULL OR p_cutoff > now() - interval '14 days'`, with the
>    message `download links are kept for at least 14 days after the delivery was sent`. Change the
>    internal-note text to say "14 days after the delivery was sent, plus any paid storage extension". Keep
>    every other rule (daily limit, protection, paid extensions) exactly as it is.
> 3. Add `public.customer_download_expiry(p_order_id uuid) RETURNS timestamptz`, `LANGUAGE sql STABLE
>    SECURITY DEFINER SET search_path = public`. It returns `download_link_expiry(order_id, dispatched_at)`
>    for the order's most recently dispatched delivery (status `dispatched` or `downloaded`), and only when the
>    order belongs to the signed-in photographer (`orders.photographer_id` belongs to a photographer whose
>    `user_id = auth.uid()`). Otherwise it returns NULL. `REVOKE ALL ... FROM PUBLIC, anon`;
>    `GRANT EXECUTE ... TO authenticated`.
> 4. Regenerate the Supabase types.
>
> Do not change any other table, policy, function, workflow or setting. Do not delete any existing download
> link as part of the migration.

## What happens when it is applied
- Links already sent keep working until 14 days after their delivery was sent (plus paid extensions). Links
  older than that become due for the daily cleanup on the next run. **Owner decision:** if deliveries were sent
  more than 14 days ago and customers expect 90 days, tell them first or apply the change only to new deliveries.
- The customer account page shows "Download available until" (through `customer_download_expiry`).
- The delivery email states the date (through `download_link_expiry`, service role).
- The download page follows the database expiry, so a paid extension keeps the link working.

## Tests to update with the migration
`src/test/download-link-cleanup.test.ts` still checks the 90-day database floor (it runs the real migrations on
a local PostgreSQL). After the migration: change its 90-day expectations (91/120-day deliveries, "at least 90
days", `interval '90 days'`) to 14 days, and add a test for `customer_download_expiry` (own order: the date;
someone else's order or anon: NULL).
