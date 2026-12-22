# Lovable handover: 14-day download links (database part)

**Status:** applied by Lovable on 22 December 2026 as `drizzle/migrations/0024_download_link_retention_14_days.sql`
(identical to the SQL file here; 14-day rule from 2026-12-22 00:39:43 UTC; read-only checks V1, V2 and V4–V9 as
expected, V3 refused to Lovable's read-only role by design; 0 stored links at the time). Kept below for the record.
**Originally prepared:** 22 December 2026. Database changes go through Lovable; nobody hand-writes
`drizzle/migrations`. Apply this migration **before** merging PR #5 ("14-day download links"): until it exists
the database refuses any cleanup cutoff under 90 days, and the account page has no expiry to show.

Owner policy (22 December 2026): a delivery's download link is kept 14 days after the delivery was sent, plus
every paid storage extension. Links already sent keep the 90 days they were sent with.

## 1. The migration

The exact SQL is in [`lovable-0024-download-link-14-days.sql`](lovable-0024-download-link-14-days.sql). It was
checked on a disposable local PostgreSQL on top of migrations 0020–0022 (7 checks, all passed; see section 5).

| Part | What it does |
|---|---|
| New table `download_link_retention_policy` | One row, written once: `fourteen_day_rule_from` = the moment the migration runs, `legacy_days` 90, `retention_days` 14. Service role read only, RLS on, update and delete refused (`refuse_history_change`). |
| New function `download_link_base_days(dispatched_at)` | 90 for deliveries sent before `fourteen_day_rule_from`, otherwise 14. Service role only. |
| `download_link_expiry(order_id, dispatched_at)` replaced | `dispatched_at + base days + paid extension months`. Same signature and grants (service role only). |
| `download_link_protection(order_id, delivery_id)` replaced | Same rules in the same order (dispute, hold, refund, correction, delivery issue). The last rule now protects every link still inside its retention period: label `storage_extension` if months were paid, otherwise `retention_period`. |
| `erase_expired_download_links(cutoff, limit)` replaced | Floor 14 days instead of 90. The note text names the 14-day / legacy 90-day rule. Daily limit (1,000), batching, locking and the returned JSON are unchanged. |
| New function `customer_download_expiry(order_id)` | `SECURITY DEFINER`. Returns the link's expiry for the newest sent delivery (`dispatched`/`downloaded`) only when the order belongs to the signed-in photographer (`photographers.user_id = auth.uid()`); otherwise NULL. Returns a date only. Execute: `authenticated`, `service_role`; not `anon`. |

Unchanged: `paid_storage_months`, `record_storage_extension`, `record_storage_extension_outcome` (they call
`download_link_expiry`, so the expiry they record before and after an extension follows the new rule
automatically), `delivery_download_links`, the encrypted link (`url_ciphertext`), the access token, RLS on all
existing tables, the engine feed function.

## 2. Prompt to paste into Lovable

> Create one new database migration containing exactly the SQL in `docs/lovable-0024-download-link-14-days.sql`
> from this repository's branch `orvell/retention-14-day-links`. Use it verbatim: do not rewrite, reorder or
> "improve" it, and do not combine it with any other change.
>
> After the migration is applied, regenerate the Supabase TypeScript types.
>
> Do not change any other table, policy, function, edge function, workflow, schedule or setting. Do not delete,
> erase or modify any existing download link or delivery as part of this migration. Do not publish the site.
>
> When done, show me the migration file name and the output of these read-only queries:
> `SELECT * FROM public.download_link_retention_policy;`
> `SELECT count(*) AS sent_links FROM public.delivery_download_links l JOIN public.order_deliveries d ON d.id = l.delivery_id WHERE l.url_ciphertext IS NOT NULL AND d.dispatched_at IS NOT NULL;`

## 3. What depends on it

| Dependency | Where | Effect |
|---|---|---|
| Daily cleanup schedule `download-link-cleanup-daily` (03:00 UTC) → workflow `download-link-cleanup` → `runDownloadLinkCleanup` → `erase_expired_download_links(now() − DOWNLOAD_LINK_KEEP_DAYS, 200)` | `src/lib/workflows/download-link-cleanup/index.ts`, `download-link-cleanup(.server).ts` | **Ordering matters.** Today's code asks for 90 days, which the new floor (14) accepts, so applying the migration first is safe. PR #5 asks for 14 days, which the old floor (90) refuses: merging PR #5 before the migration makes the daily run fail (no data lost, but it errors every day). |
| Download page `/d/<token>` | `download-access(.server).ts` | PR #5 reads `download_link_expiry` (includes paid extensions). Before PR #5 the page uses a fixed 90 days from dispatch, which is never earlier than the new database rule. |
| Delivery email | `delivery-email.server.ts`, `delivery-sent.tsx` | PR #5 shows "available until" from `download_link_expiry`. |
| Account page | `account-queries.ts`, `account.tsx` | PR #5 calls `customer_download_expiry`; until the migration exists the call fails quietly and no date is shown. |
| Admin order page | `order-retention.server.ts`, `order-retention-panel.tsx` | Calls `download_link_protection` and `download_link_expiry`. New label `retention_period` ("within its retention period") added in PR #5. |
| Engine feed | `engine-api.server.ts` | Attaches `download_link_expiry` as `storage_extended_until` only for orders with a storage extension. Unchanged; with the new rule the value is 14 days + months. |
| Paid extensions (Stripe webhook) | `record_storage_extension`, `_outcome` | Unchanged; their recorded "expiry before/after" now uses the new rule. |
| Tests | `src/test/download-link-cleanup.test.ts` | Loads 0020–0022 and 0024; includes the seven checks from section 5, item 8. |

## 4. Existing 90-day links

- **Nothing already sent is shortened.** Every delivery sent before the migration runs keeps 90 days from its
  dispatch, plus paid extensions, through `download_link_base_days`. The cleanup cannot erase them early: the
  protection rule marks them `retention_period` until their 90 days are over.
- **New deliveries** (sent after the migration runs) get 14 days plus paid extensions.
- **Production today:** the Mac engine has recorded 0 deliveries, so there should be no sent links. The
  `sent_links` query in the prompt confirms this. If it returns 0, the legacy rule is inactive but harmless.
- The cut-over moment is fixed when the migration runs and cannot be changed afterwards.
- The MASV download link itself has its own expiry at MASV; the website never extends it.

## 5. Verification after Lovable applies it (read-only; no customer data changed)

1. **Migration present:** a new file in `drizzle/migrations/` whose SQL matches
   `docs/lovable-0024-download-link-14-days.sql` exactly (diff it). Types regenerated: `download_link_retention_policy`
   and `customer_download_expiry` appear in `src/integrations/supabase/types.ts`.
2. **Policy row:** `SELECT * FROM download_link_retention_policy;` returns one row, `legacy_days` 90,
   `retention_days` 14, `fourteen_day_rule_from` ≈ the time it was applied.
3. **Sent links unaffected:** for every stored link,
   `SELECT d.id, d.dispatched_at, download_link_expiry(d.order_id, d.dispatched_at), download_link_protection(d.order_id, d.id) FROM order_deliveries d JOIN delivery_download_links l ON l.delivery_id = d.id WHERE l.url_ciphertext IS NOT NULL;`
   shows expiry = dispatched + 90 days (+ months) for deliveries sent before the cut-over.
4. **Floor:** `SELECT erase_expired_download_links(now() - interval '13 days', 1);` must fail with "at least 14
   days" (it erases nothing when it fails). Do not run it with a valid cutoff by hand.
5. **Grants:** `customer_download_expiry` executable by `authenticated`, not `anon`; `download_link_expiry` and
   `download_link_base_days` service role only.
6. **Next daily cleanup run** (still on today's 90-day code): succeeds, `erased` 0 unless links over 90 days exist.
7. **Then** merge PR #5 (owner approval), publish (owner approval), and check: the account page shows "Download
   available until" for a delivered order; the next daily cleanup run succeeds with the 14-day cutoff.
8. **Repository tests:** update `src/test/download-link-cleanup.test.ts` to load the new migration, change its
   90-day expectations to the new rules, and add the seven checks from the local verification (fixed policy
   row; 13-day cutoff refused; legacy 90 days kept and protected as `retention_period`; new deliveries erased
   after 14 days; paid extension adds months and protects, refund removes it; dispute protects; customer
   expiry only for the owner, not anon). Run with the local PostgreSQL:
   `PATH="/opt/homebrew/opt/postgresql@16/bin:$PATH" LC_ALL=en_US.UTF-8 npx vitest run src/test/download-link-cleanup.test.ts`.
