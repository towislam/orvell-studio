-- ===== 1. Owner test orders =====
CREATE FUNCTION public.guard_order_test_status()
 RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $fn$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.payment_status::text = 'waived_test' AND COALESCE(current_setting('orvell.owner_test', true), '') <> 'on' THEN
      RAISE EXCEPTION 'An owner test order can only be created through the owner test routine' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.payment_status IS DISTINCT FROM OLD.payment_status
        AND (OLD.payment_status::text = 'waived_test' OR NEW.payment_status::text = 'waived_test') THEN
    RAISE EXCEPTION 'An owner test order never becomes a payment, and a payment never becomes a test order' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.payment_status::text = 'waived_test' AND (NEW.stripe_payment_reference IS NOT NULL OR NEW.amount_pence <> 0) THEN
    RAISE EXCEPTION 'An owner test order has no Stripe payment and no amount' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.guard_order_test_status() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_order_test_status() TO service_role;

CREATE TRIGGER orders_guard_test_status BEFORE INSERT OR UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_order_test_status();

CREATE OR REPLACE FUNCTION public.issue_upload_invitation(p_order_id uuid, p_token_hash text, p_expires_at timestamp with time zone, p_reason text, p_issued_by uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_id uuid;
  v_old record;
BEGIN
  PERFORM 1 FROM public.orders WHERE id = p_order_id
    AND (payment_status::text = 'paid' OR (payment_status::text = 'waived_test' AND stripe_payment_reference IS NULL))
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order is not a paid order' USING ERRCODE = 'P0001';
  END IF;
  IF p_reason = 'order_created' AND EXISTS (SELECT 1 FROM public.upload_invitations WHERE order_id = p_order_id) THEN
    RETURN NULL;
  END IF;
  FOR v_old IN UPDATE public.upload_invitations SET status = 'revoked', revoked_at = now() WHERE order_id = p_order_id AND status = 'active' RETURNING id LOOP
    INSERT INTO public.upload_invitation_events (invitation_id, order_id, event, detail) VALUES (v_old.id, p_order_id, 'revoked', jsonb_build_object('because', 'replaced'));
  END LOOP;
  INSERT INTO public.upload_invitations (order_id, token_hash, expires_at, reason, issued_by)
    VALUES (p_order_id, p_token_hash, p_expires_at, p_reason, p_issued_by) RETURNING id INTO v_id;
  INSERT INTO public.upload_invitation_events (invitation_id, order_id, event, detail) VALUES (v_id, p_order_id, 'created', jsonb_build_object('reason', p_reason));
  RETURN v_id;
END $function$;

CREATE FUNCTION public.create_owner_test_order(p_email text, p_name text, p_business_name text, p_package_name text, p_photograph_count integer, p_created_by uuid, p_note text)
 RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $fn$
DECLARE
  v_photographer uuid;
  v_order uuid;
BEGIN
  IF ((p_package_name, p_photograph_count) IN (('ESSENTIAL', 300), ('CLASSIC', 500), ('SIGNATURE', 800), ('PREMIUM', 1000), ('ULTIMATE', 1500))) IS NOT TRUE THEN
    RAISE EXCEPTION 'unknown package for an owner test order' USING ERRCODE = 'P0001';
  END IF;
  IF p_created_by IS NULL OR NOT public.has_role(p_created_by, 'admin') THEN
    RAISE EXCEPTION 'only an administrator can create an owner test order' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('orvell.owner_test', 'on', true);

  INSERT INTO public.photographers (name, business_name, email)
  VALUES (p_name, p_business_name, p_email)
  ON CONFLICT (lower(email)) DO NOTHING
  RETURNING id INTO v_photographer;
  IF v_photographer IS NULL THEN
    SELECT id INTO STRICT v_photographer FROM public.photographers WHERE lower(email) = lower(p_email);
  END IF;

  INSERT INTO public.orders (photographer_id, package_name, photograph_count, amount_pence, currency, stripe_payment_reference, payment_status)
  VALUES (v_photographer, p_package_name, p_photograph_count, 0, 'gbp', NULL, 'waived_test')
  RETURNING id INTO v_order;

  INSERT INTO public.order_internal_notes (order_id, author_id, note) VALUES (v_order, p_created_by, p_note);
  RETURN v_order;
END $fn$;
REVOKE ALL ON FUNCTION public.create_owner_test_order(text, text, text, text, integer, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_owner_test_order(text, text, text, text, integer, uuid, text) TO service_role;

-- ===== Shared: append-only guard =====
CREATE FUNCTION public.refuse_history_change()
 RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $fn$
BEGIN
  RAISE EXCEPTION '% is an append-only history: rows cannot be changed or removed', TG_TABLE_NAME USING ERRCODE = 'check_violation';
END $fn$;
REVOKE ALL ON FUNCTION public.refuse_history_change() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refuse_history_change() TO service_role;

-- ===== 2. Retention event history =====
CREATE TABLE public.order_retention_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id),
  kind text NOT NULL CHECK (kind IN ('dispute','refund','storage_extension','cancelled','cancellation_withdrawn','hold_placed','hold_released')),
  ref text NOT NULL CHECK (length(ref) BETWEEN 1 AND 255),
  status text CHECK (status IS NULL OR length(status) <= 50),
  occurred_at timestamptz NOT NULL,
  event_id text NOT NULL UNIQUE,
  source text NOT NULL CHECK (source IN ('stripe','admin')),
  livemode boolean,
  months integer CHECK (months IS NULL OR months BETWEEN 1 AND 60),
  full_refund boolean,
  amount_pence integer,
  note text CHECK (note IS NULL OR length(note) <= 500),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.order_retention_events (order_id, occurred_at);
GRANT SELECT ON public.order_retention_events TO authenticated;
GRANT ALL ON public.order_retention_events TO service_role;
ALTER TABLE public.order_retention_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read retention events" ON public.order_retention_events FOR SELECT TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')));
CREATE TRIGGER order_retention_events_append_only BEFORE UPDATE OR DELETE ON public.order_retention_events
  FOR EACH ROW EXECUTE FUNCTION public.refuse_history_change();

CREATE FUNCTION public.record_stripe_order_event(p_stripe_event_id text, p_livemode boolean, p_payment_reference text, p_kind text, p_ref text, p_status text, p_occurred_at timestamptz, p_full_refund boolean)
 RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $fn$
DECLARE
  v_order uuid;
  v_payment text;
  v_rows integer;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('dispute', 'refund') THEN
    RAISE EXCEPTION 'unknown Stripe order event kind' USING ERRCODE = 'P0001';
  END IF;
  SELECT id, payment_status::text INTO v_order, v_payment FROM public.orders WHERE stripe_payment_reference = p_payment_reference FOR UPDATE;
  IF NOT FOUND THEN RETURN 'order_not_found'; END IF;

  INSERT INTO public.order_retention_events (order_id, kind, ref, status, occurred_at, event_id, source, livemode, full_refund)
  VALUES (v_order, p_kind, p_ref, p_status, p_occurred_at, p_stripe_event_id, 'stripe', p_livemode, p_full_refund)
  ON CONFLICT (event_id) DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN RETURN 'duplicate'; END IF;

  IF p_kind = 'refund' AND p_status = 'succeeded' AND p_full_refund IS TRUE AND v_payment = 'paid' THEN
    UPDATE public.orders SET payment_status = 'refunded' WHERE id = v_order;
  END IF;
  UPDATE public.orders SET updated_at = now() WHERE id = v_order;
  RETURN 'recorded';
END $fn$;
REVOKE ALL ON FUNCTION public.record_stripe_order_event(text, boolean, text, text, text, text, timestamptz, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_stripe_order_event(text, boolean, text, text, text, text, timestamptz, boolean) TO service_role;

CREATE FUNCTION public.record_storage_extension(p_order_reference text, p_email text, p_session_id text, p_stripe_event_id text, p_livemode boolean, p_months integer, p_amount_pence integer, p_occurred_at timestamptz)
 RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $fn$
DECLARE
  v_order uuid;
  v_email text;
  v_rows integer;
BEGIN
  SELECT o.id, p.email INTO v_order, v_email
    FROM public.orders o JOIN public.photographers p ON p.id = o.photographer_id
    WHERE o.order_reference = p_order_reference FOR UPDATE OF o;
  IF NOT FOUND THEN RETURN 'order_not_found'; END IF;
  IF (lower(v_email) = lower(p_email)) IS NOT TRUE THEN RETURN 'email_mismatch'; END IF;

  INSERT INTO public.order_retention_events (order_id, kind, ref, status, occurred_at, event_id, source, livemode, months, amount_pence)
  VALUES (v_order, 'storage_extension', p_session_id, 'paid', p_occurred_at, p_stripe_event_id, 'stripe', p_livemode, p_months, p_amount_pence)
  ON CONFLICT (event_id) DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;

  UPDATE public.stripe_payment_exceptions SET status = 'resolved', order_id = v_order, resolved_at = now()
    WHERE stripe_session_id = p_session_id AND status <> 'resolved';
  IF v_rows = 0 THEN RETURN 'duplicate'; END IF;

  UPDATE public.orders SET updated_at = now() WHERE id = v_order;
  RETURN 'recorded';
END $fn$;
REVOKE ALL ON FUNCTION public.record_storage_extension(text, text, text, text, boolean, integer, integer, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_storage_extension(text, text, text, text, boolean, integer, integer, timestamptz) TO service_role;

CREATE FUNCTION public.record_admin_retention_event(p_order_id uuid, p_kind text, p_note text, p_admin_id uuid)
 RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $fn$
DECLARE
  v_rows integer;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('cancelled', 'cancellation_withdrawn', 'hold_placed', 'hold_released') THEN
    RAISE EXCEPTION 'unknown retention event kind' USING ERRCODE = 'P0001';
  END IF;
  IF p_admin_id IS NULL OR NOT public.has_role(p_admin_id, 'admin') THEN
    RAISE EXCEPTION 'only an administrator can record a retention event' USING ERRCODE = 'P0001';
  END IF;
  IF p_note IS NULL OR length(p_note) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'the note must be 3 to 500 characters' USING ERRCODE = 'P0001';
  END IF;
  PERFORM 1 FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order not found' USING ERRCODE = 'P0001'; END IF;

  INSERT INTO public.order_retention_events (order_id, kind, ref, occurred_at, event_id, source, note, created_by)
  VALUES (p_order_id, p_kind, p_kind, now(), 'admin_' || gen_random_uuid(), 'admin', p_note, p_admin_id)
  ON CONFLICT (event_id) DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN RETURN 'duplicate'; END IF;

  UPDATE public.orders SET updated_at = now() WHERE id = p_order_id;
  RETURN 'recorded';
END $fn$;
REVOKE ALL ON FUNCTION public.record_admin_retention_event(uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_admin_retention_event(uuid, text, text, uuid) TO service_role;

-- ===== 3. Terms acceptance per order =====
ALTER TABLE public.orders
  ADD COLUMN order_type text CHECK (order_type IN ('photographer','direct')),
  ADD COLUMN terms_version text CHECK (terms_version ~ '^[A-Za-z0-9._-]{1,32}$'),
  ADD COLUMN privacy_version text CHECK (privacy_version ~ '^[A-Za-z0-9._-]{1,32}$'),
  ADD COLUMN dps_version text CHECK (dps_version ~ '^[A-Za-z0-9._-]{1,32}$'),
  ADD COLUMN terms_accepted_at timestamptz,
  ADD COLUMN acceptance_source text CHECK (acceptance_source IN ('stripe_payment_link'));

CREATE FUNCTION public.guard_terms_acceptance()
 RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $fn$
BEGIN
  IF OLD.terms_accepted_at IS NOT NULL AND (
       NEW.order_type IS DISTINCT FROM OLD.order_type
    OR NEW.terms_version IS DISTINCT FROM OLD.terms_version
    OR NEW.privacy_version IS DISTINCT FROM OLD.privacy_version
    OR NEW.dps_version IS DISTINCT FROM OLD.dps_version
    OR NEW.terms_accepted_at IS DISTINCT FROM OLD.terms_accepted_at
    OR NEW.acceptance_source IS DISTINCT FROM OLD.acceptance_source) THEN
    RAISE EXCEPTION 'A recorded terms acceptance cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.guard_terms_acceptance() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_terms_acceptance() TO service_role;
CREATE TRIGGER orders_guard_terms_acceptance BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_terms_acceptance();

CREATE TABLE public.order_acceptance_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id),
  customer_id uuid NOT NULL REFERENCES public.photographers(id),
  stripe_event_id text NOT NULL UNIQUE,
  outcome text NOT NULL CHECK (outcome IN ('recorded','rejected')),
  reject_reason text CHECK (reject_reason IS NULL OR reject_reason ~ '^[a-z_]{1,60}$'),
  order_type text CHECK (order_type IN ('photographer','direct')),
  terms_version text, privacy_version text, dps_version text,
  accepted_at timestamptz,
  source text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.order_acceptance_events (order_id);
CREATE INDEX ON public.order_acceptance_events (customer_id);
GRANT SELECT ON public.order_acceptance_events TO authenticated;
GRANT ALL ON public.order_acceptance_events TO service_role;
ALTER TABLE public.order_acceptance_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Customers read own acceptance events, admins read all" ON public.order_acceptance_events FOR SELECT TO authenticated
  USING (customer_id IN (SELECT id FROM public.photographers WHERE user_id = (select auth.uid()))
         OR (select public.has_role((select auth.uid()), 'admin')));
CREATE TRIGGER order_acceptance_events_append_only BEFORE UPDATE OR DELETE ON public.order_acceptance_events
  FOR EACH ROW EXECUTE FUNCTION public.refuse_history_change();

CREATE FUNCTION public.record_terms_acceptance(p_order_id uuid, p_stripe_event_id text, p_outcome text, p_reject_reason text, p_order_type text, p_terms_version text, p_privacy_version text, p_dps_version text, p_accepted_at timestamptz, p_source text)
 RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $fn$
DECLARE
  v_customer uuid;
  v_accepted timestamptz;
  v_rows integer;
BEGIN
  IF p_outcome IS NULL OR p_outcome NOT IN ('recorded', 'rejected') THEN
    RAISE EXCEPTION 'unknown acceptance outcome' USING ERRCODE = 'P0001';
  END IF;
  SELECT photographer_id, terms_accepted_at INTO v_customer, v_accepted FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order not found' USING ERRCODE = 'P0001'; END IF;

  INSERT INTO public.order_acceptance_events (order_id, customer_id, stripe_event_id, outcome, reject_reason, order_type, terms_version, privacy_version, dps_version, accepted_at, source)
  VALUES (p_order_id, v_customer, p_stripe_event_id, p_outcome, p_reject_reason, p_order_type, p_terms_version, p_privacy_version, p_dps_version, p_accepted_at, p_source)
  ON CONFLICT (stripe_event_id) DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN RETURN 'duplicate'; END IF;

  IF p_outcome = 'recorded' AND v_accepted IS NULL THEN
    UPDATE public.orders
      SET order_type = p_order_type, terms_version = p_terms_version, privacy_version = p_privacy_version, dps_version = p_dps_version,
          terms_accepted_at = p_accepted_at, acceptance_source = p_source, updated_at = now()
      WHERE id = p_order_id;
  END IF;
  RETURN p_outcome;
END $fn$;
REVOKE ALL ON FUNCTION public.record_terms_acceptance(uuid, text, text, text, text, text, text, text, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_terms_acceptance(uuid, text, text, text, text, text, text, text, timestamptz, text) TO service_role;

-- ===== 4. Tracked download page =====
ALTER TABLE public.delivery_download_links
  ADD COLUMN access_token_hash text UNIQUE CHECK (access_token_hash ~ '^[0-9a-f]{64}$'),
  ADD COLUMN first_opened_at timestamptz,
  ADD COLUMN last_opened_at timestamptz,
  ADD COLUMN open_count integer NOT NULL DEFAULT 0;

CREATE FUNCTION public.record_download_page_open(p_delivery_id uuid, p_at timestamptz)
 RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $fn$
BEGIN
  UPDATE public.delivery_download_links
    SET first_opened_at = COALESCE(first_opened_at, p_at), last_opened_at = p_at, open_count = open_count + 1
    WHERE delivery_id = p_delivery_id;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE public.orders SET updated_at = now()
    WHERE id = (SELECT order_id FROM public.order_deliveries WHERE id = p_delivery_id);
END $fn$;
REVOKE ALL ON FUNCTION public.record_download_page_open(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_download_page_open(uuid, timestamptz) TO service_role;

CREATE FUNCTION public.erase_download_link_for_ended_delivery()
 RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $fn$
BEGIN
  IF NEW.status IN ('superseded', 'rejected') THEN
    UPDATE public.delivery_download_links SET url_ciphertext = NULL, erased_at = COALESCE(erased_at, now())
      WHERE delivery_id = NEW.id;
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.erase_download_link_for_ended_delivery() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.erase_download_link_for_ended_delivery() TO service_role;
CREATE TRIGGER order_deliveries_erase_download_link AFTER UPDATE OF status ON public.order_deliveries
  FOR EACH ROW EXECUTE FUNCTION public.erase_download_link_for_ended_delivery();

-- ===== 5. Engine feed =====
CREATE OR REPLACE FUNCTION public.engine_order_changes(p_after_changed_at timestamp with time zone, p_after_order_id uuid, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(jsonb_agg(s.item ORDER BY s.t, s.id), '[]'::jsonb) FROM (
    SELECT date_trunc('milliseconds', o.updated_at) AS t, o.id,
      jsonb_build_object(
        'order_id', o.id, 'order_reference', o.order_reference, 'package_name', o.package_name,
        'photograph_count', o.photograph_count, 'payment_status', o.payment_status, 'workflow_status', o.workflow_status,
        'stripe_payment_reference', o.stripe_payment_reference, 'business_name', p.business_name, 'name', p.name,
        'created_at', to_char(o.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'changed_at', to_char(o.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'upload_received_at', to_char(u.verified_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'upload_masv_package_id', u.masv_package_id,
        'has_dispatched_delivery', EXISTS (SELECT 1 FROM public.order_deliveries d WHERE d.order_id = o.id AND d.status IN ('dispatched', 'downloaded'))
      ) || jsonb_build_object(
        'retention_events', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'kind', e.kind, 'ref', e.ref, 'status', e.status,
            'occurred_at', to_char(e.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'event_id', e.event_id, 'months', e.months, 'full_refund', e.full_refund) ORDER BY e.occurred_at, e.event_id)
          FROM public.order_retention_events e WHERE e.order_id = o.id), '[]'::jsonb),
        'delivery_facts', COALESCE((
          SELECT jsonb_agg(jsonb_build_object('version', d.delivery_version, 'status', d.status) ORDER BY d.staged_at, d.id)
          FROM public.order_deliveries d WHERE d.order_id = o.id), '[]'::jsonb),
        'acceptance_order_type', o.order_type,
        'acceptance_customer_id', o.photographer_id::text,
        'terms_version', o.terms_version, 'privacy_version', o.privacy_version, 'dps_version', o.dps_version,
        'terms_accepted_at', to_char(o.terms_accepted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'download_page_opens', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'version', d.delivery_version,
            'first_opened_at', to_char(l.first_opened_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY d.staged_at, d.id)
          FROM public.order_deliveries d JOIN public.delivery_download_links l ON l.delivery_id = d.id
          WHERE d.order_id = o.id AND l.first_opened_at IS NOT NULL), '[]'::jsonb)
      ) || CASE WHEN o.payment_status::text = 'paid' OR (o.payment_status::text = 'waived_test' AND o.stripe_payment_reference IS NULL)
             THEN jsonb_build_object('email', p.email) ELSE '{}'::jsonb END AS item
    FROM public.orders o JOIN public.photographers p ON p.id = o.photographer_id
    LEFT JOIN LATERAL (
      -- Use the first accepted upload, not a manual order timestamp, a retry or an extra/late package.
      SELECT a.verified_at, a.masv_package_id
      FROM public.upload_attempts a JOIN public.upload_invitations i
        ON i.id = a.invitation_id AND i.completed_attempt_id = a.id AND i.order_id = o.id
      WHERE a.order_id = o.id AND a.status = 'verified' AND a.verified_at IS NOT NULL
      ORDER BY a.verified_at, a.id
      LIMIT 1
    ) u ON true
    WHERE o.updated_at < now() - interval '3 seconds'
      AND (p_after_changed_at IS NULL OR (date_trunc('milliseconds', o.updated_at), o.id) > (p_after_changed_at, p_after_order_id))
    ORDER BY 1, 2
    LIMIT GREATEST(p_limit, 1)
  ) s
$function$;