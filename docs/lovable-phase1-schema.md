# Phase 1 database changes: prompt for Lovable

The code in this branch needs the database changes below. AGENTS.md reserves migrations and the generated types
for Lovable, so this branch contains none. **Order of work:**

1. Paste the prompt below into Lovable (on `main`). Lovable writes the migration and regenerates
   `src/integrations/supabase/types.ts`.
2. Merge `main` into this branch (a merge, not a rebase).
3. Merge this branch. Publish only when you decide to.

Until step 1 is done, the new screens report "not available" and the Stripe events answer with retries. Nothing
existing breaks.

---

## Prompt

> Make exactly these database changes in **two migrations**, in this order. Change no page, component or other
> table.
> - **Migration A** contains only the enum value in section 1. Postgres cannot use a new enum value in the same
>   transaction that adds it.
> - **Migration B** contains everything else. In it, compare `payment_status` as text (`payment_status::text = 'waived_test'`)
>   wherever it appears.
>
> Apart from that, keep to the rules below. Every new
> routine is `SECURITY INVOKER`, `SET search_path = public`, and executable by `service_role` only: revoke it from
> PUBLIC, anon and authenticated. Then regenerate the Supabase types.
>
> ### 1. Owner test orders (no payment)
>
> Migration A, alone:
> ```sql
> ALTER TYPE public.payment_status ADD VALUE IF NOT EXISTS 'waived_test';
> ```
>
> Migration B: add a trigger `orders_guard_test_status` (BEFORE INSERT OR UPDATE on `public.orders`) that raises
> an exception only in these cases:
> - **INSERT** of a row with `payment_status 'waived_test'` while `current_setting('orvell.owner_test', true)` is not
>   `'on'`. Only the routine below sets that, so no admin form, browser or webhook can create a test order.
> - **UPDATE** where `OLD.payment_status` and `NEW.payment_status` differ and either of them is `'waived_test'`. A
>   test order never becomes a payment, and a payment never becomes a test order. Every other update of a test
>   order (workflow stage, upload confirmation, delivery status, `updated_at`) must pass.
> - Any row with `payment_status 'waived_test'` and a non-null `stripe_payment_reference`, or an `amount_pence` other
>   than 0.
>
> Replace `issue_upload_invitation`, keeping its signature, grants and everything else unchanged. Change only the
> first check, so that it also accepts owner test orders:
> ```sql
> PERFORM 1 FROM public.orders WHERE id = p_order_id
>   AND (payment_status::text = 'paid' OR (payment_status::text = 'waived_test' AND stripe_payment_reference IS NULL))
>   FOR UPDATE;
> ```
>
> Routine:
> `create_owner_test_order(p_email text, p_name text, p_business_name text, p_package_name text, p_photograph_count integer, p_created_by uuid, p_note text) RETURNS uuid`
> - Refuse any package and count pair except ESSENTIAL 300, CLASSIC 500, SIGNATURE 800, PREMIUM 1000 and
>   ULTIMATE 1500.
> - Refuse unless `p_created_by` has the admin role (`has_role(p_created_by, 'admin')`).
> - Run `PERFORM set_config('orvell.owner_test', 'on', true);`.
> - Upsert the photographer exactly as `create_stripe_order` does (by `lower(email)`).
> - Insert the order with `payment_status 'waived_test'`, `amount_pence 0`, `currency 'gbp'` and
>   `stripe_payment_reference NULL`. The workflow status keeps its default.
> - Insert `p_note` into `order_internal_notes`, and return the order id.
>
> Revenue figures already count `paid` only. Add no other change for them.
>
> ### 2. Retention event history (append-only)
>
> ```sql
> CREATE TABLE public.order_retention_events (
>   id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
>   order_id uuid NOT NULL REFERENCES public.orders(id),
>   kind text NOT NULL CHECK (kind IN ('dispute','refund','storage_extension','cancelled','cancellation_withdrawn','hold_placed','hold_released')),
>   ref text NOT NULL CHECK (length(ref) BETWEEN 1 AND 255),
>   status text CHECK (status IS NULL OR length(status) <= 50),
>   occurred_at timestamptz NOT NULL,
>   event_id text NOT NULL UNIQUE,          -- Stripe event id, or 'admin_<uuid>'
>   source text NOT NULL CHECK (source IN ('stripe','admin')),
>   livemode boolean,
>   months integer CHECK (months IS NULL OR months BETWEEN 1 AND 60),
>   full_refund boolean,
>   amount_pence integer,
>   note text CHECK (note IS NULL OR length(note) <= 500),
>   created_by uuid,
>   created_at timestamptz NOT NULL DEFAULT now()
> );
> CREATE INDEX ON public.order_retention_events (order_id, occurred_at);
> ```
> - RLS: on. Admins (`has_role(auth.uid(), 'admin')`) can SELECT. No INSERT, UPDATE or DELETE policies.
> - A trigger refuses every UPDATE and DELETE, for every role.
>
> Routines. Each returns text. Each inserts with `ON CONFLICT (event_id) DO NOTHING` and returns `'duplicate'` when
> nothing was inserted. After a real insert, each runs `UPDATE orders SET updated_at = now() WHERE id = <order>`, so
> the engine feed sees the change.
> - `record_stripe_order_event(p_stripe_event_id text, p_livemode boolean, p_payment_reference text, p_kind text, p_ref text, p_status text, p_occurred_at timestamptz, p_full_refund boolean)`:
>   - Find the order by `stripe_payment_reference = p_payment_reference`. If there is none, return `'order_not_found'`.
>   - `p_kind` must be `'dispute'` or `'refund'`. Insert with `source 'stripe'`.
>   - When `p_kind = 'refund'`, `p_status = 'succeeded'`, `p_full_refund` is true and the order is `'paid'`, set the
>     order's `payment_status = 'refunded'`. Return `'recorded'`.
> - `record_storage_extension(p_order_reference text, p_email text, p_session_id text, p_stripe_event_id text, p_livemode boolean, p_months integer, p_amount_pence integer, p_occurred_at timestamptz)`:
>   - Find the order by `order_reference`. If there is none, return `'order_not_found'`.
>   - Return `'email_mismatch'` unless `lower(photographer.email) = lower(p_email)`.
>   - Insert `kind 'storage_extension'`, `ref p_session_id`, `status 'paid'`, `months`, `amount_pence` and
>     `source 'stripe'`.
>   - Mark the session's open payment exception resolved, as `create_stripe_order` does
>     (`UPDATE stripe_payment_exceptions SET status = 'resolved', order_id = <order>, resolved_at = now() WHERE stripe_session_id = p_session_id AND status <> 'resolved'`).
>     Do this for both `'recorded'` and `'duplicate'`.
>   - Return `'recorded'`.
> - `record_admin_retention_event(p_order_id uuid, p_kind text, p_note text, p_admin_id uuid)`:
>   - `p_kind` must be one of `cancelled`, `cancellation_withdrawn`, `hold_placed` or `hold_released`.
>   - `p_admin_id` must have the admin role, and `p_note` must be 3 to 500 characters.
>   - Insert with `event_id 'admin_' || gen_random_uuid()`, `occurred_at now()`, `ref = p_kind`, `source 'admin'`
>     and `created_by p_admin_id`. Return `'recorded'`.
>
> ### 3. Terms acceptance per order (write-once)
>
> ```sql
> ALTER TABLE public.orders
>   ADD COLUMN order_type text CHECK (order_type IN ('photographer','direct')),
>   ADD COLUMN terms_version text CHECK (terms_version ~ '^[A-Za-z0-9._-]{1,32}$'),
>   ADD COLUMN privacy_version text CHECK (privacy_version ~ '^[A-Za-z0-9._-]{1,32}$'),
>   ADD COLUMN dps_version text CHECK (dps_version ~ '^[A-Za-z0-9._-]{1,32}$'),
>   ADD COLUMN terms_accepted_at timestamptz,
>   ADD COLUMN acceptance_source text CHECK (acceptance_source IN ('stripe_payment_link'));
>
> CREATE TABLE public.order_acceptance_events (
>   id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
>   order_id uuid NOT NULL REFERENCES public.orders(id),
>   customer_id uuid NOT NULL REFERENCES public.photographers(id),
>   stripe_event_id text NOT NULL UNIQUE,
>   outcome text NOT NULL CHECK (outcome IN ('recorded','rejected')),
>   reject_reason text CHECK (reject_reason IS NULL OR reject_reason ~ '^[a-z_]{1,60}$'),
>   order_type text CHECK (order_type IN ('photographer','direct')),
>   terms_version text, privacy_version text, dps_version text,
>   accepted_at timestamptz,
>   source text NOT NULL,
>   created_at timestamptz NOT NULL DEFAULT now()
> );
> ```
> - A trigger on `orders` refuses any change to `order_type`, `terms_version`, `privacy_version`, `dps_version`,
>   `terms_accepted_at` and `acceptance_source` once `OLD.terms_accepted_at` is set. Existing orders keep nulls:
>   never back-fill them.
> - `order_acceptance_events`:
>   - RLS on. Admins can SELECT. The customer can SELECT rows whose `customer_id` is their own photographer id.
>   - No INSERT, UPDATE or DELETE policies, and a trigger refuses UPDATE and DELETE.
> - Routine `record_terms_acceptance(p_order_id uuid, p_stripe_event_id text, p_outcome text, p_reject_reason text, p_order_type text, p_terms_version text, p_privacy_version text, p_dps_version text, p_accepted_at timestamptz, p_source text) RETURNS text`:
>   - Insert the event (customer_id = the order's photographer_id). On a conflict, return `'duplicate'`.
>   - When `p_outcome = 'recorded'` and the order's `terms_accepted_at` is null, set the six order columns and
>     `updated_at = now()`.
>   - Return `'recorded'` or `'rejected'`.
>
> ### 4. Tracked download page
>
> ```sql
> ALTER TABLE public.delivery_download_links
>   ADD COLUMN access_token_hash text UNIQUE CHECK (access_token_hash ~ '^[0-9a-f]{64}$'),
>   ADD COLUMN first_opened_at timestamptz,
>   ADD COLUMN last_opened_at timestamptz,
>   ADD COLUMN open_count integer NOT NULL DEFAULT 0;
> ```
> - `delivery_download_links` keeps no browser access at all (no new policies).
> - Routine `record_download_page_open(p_delivery_id uuid, p_at timestamptz) RETURNS void`:
>   - set `first_opened_at = COALESCE(first_opened_at, p_at)`, `last_opened_at = p_at` and
>     `open_count = open_count + 1`;
>   - touch the order's `updated_at`;
>   - never change `order_deliveries.status` or `downloaded_at`. Opening the page is not a download.
> - Trigger on `order_deliveries` AFTER UPDATE OF status: when the new status is `superseded` or `rejected`, set
>   that delivery's `delivery_download_links.url_ciphertext = NULL` and `erased_at = now()`.
> - Keep period: enable `pg_cron`, and schedule a daily job `orvell_erase_old_download_links` that sets
>   `url_ciphertext = NULL, erased_at = now()` for every link whose delivery's `dispatched_at` is more than 90 days
>   ago (matching `DOWNLOAD_PAGE_KEEP_DAYS` in `src/lib/download-access.ts`). If `pg_cron` is not available, say so
>   instead of skipping it.
>
> ### 5. Engine feed (`engine_order_changes`)
>
> Keep every existing key, the ordering, the cursor and the 3-second delay exactly as they are. Then:
> - release `email` when `o.payment_status::text = 'paid'`, or when `o.payment_status::text = 'waived_test'` and
>   `o.stripe_payment_reference IS NULL` (instead of `= 'paid'` alone);
> - add these keys to each order object:
>   - `'retention_events'`: a JSON array, oldest first (`ORDER BY occurred_at, event_id`), of
>     `{kind, ref, status, occurred_at (ISO UTC), event_id, months, full_refund}` from `order_retention_events`;
>   - `'delivery_facts'`: a JSON array of `{version: delivery_version, status}` from `order_deliveries`;
>   - `'acceptance_order_type'`: `o.order_type`;
>   - `'acceptance_customer_id'`: `o.photographer_id::text`;
>   - `'terms_version'`, `'privacy_version'` and `'dps_version'`;
>   - `'terms_accepted_at'`: ISO UTC;
>   - `'download_page_opens'`: a JSON array of `{version: d.delivery_version, first_opened_at (ISO UTC)}` for
>     deliveries whose link has `first_opened_at` set.
>
> The website code (`src/lib/engine-order-feed.ts`) turns these raw keys into the fields the engine reads and drops
> them, so none of them reaches the engine as they are.

---

## After Lovable has applied it: owner settings (Stripe, no code)

None of these is done by this branch. Each one changes live Stripe and needs your approval.

1. **Each package Payment Link:**
   - Turn on *Require customers to accept your terms of service*, linking `https://orvellstudio.com/terms-and-conditions`.
   - Set the custom acceptance text so that it also names the Privacy Policy, linking
     `https://orvellstudio.com/privacy-policy`. Without it, the record would claim the customer accepted a policy
     the checkbox never showed. Once a Data Processing Schedule exists, name it there too, for photographers.
   - Add a required dropdown custom field with key `order_type` and options `photographer` (label "I am a wedding
     photographer") and `direct` (label "I am the couple / direct customer").
   - Add metadata `terms_version = terms-2026-12-13` and `privacy_version = privacy-2026-12-13`. Add `dps_version`
     only once a Data Processing Schedule has been approved and published.
   - Do not turn on Stripe's promotional-emails consent: marketing stays separate.
2. **Webhook endpoint** (`/api/public/stripe-webhook`): add the events `charge.dispute.created`,
   `charge.dispute.updated`, `charge.dispute.closed`, `charge.dispute.funds_withdrawn`,
   `charge.dispute.funds_reinstated`, `refund.created`, `refund.updated`, `refund.failed` and
   `charge.refund.updated`.
3. **Storage extension** (optional; off until you decide):
   - Create the product, price and Payment Link, with a required text custom field `orvell_order_reference`.
   - Then set `storageExtension` in `src/lib/pricing-catalog.ts` to `{ paymentUrl, months, pricePence }`.
