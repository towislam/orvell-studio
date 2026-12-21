ALTER TABLE public.order_retention_events
  ADD COLUMN original_expiry_at timestamptz,
  ADD COLUMN revised_expiry_at timestamptz;

-- Months of storage an order has genuinely paid for: only extensions whose latest recorded status is 'paid'.
CREATE FUNCTION public.paid_storage_months(p_order_id uuid)
 RETURNS integer LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $fn$
  SELECT COALESCE(sum(x.months), 0)::integer FROM (
    SELECT DISTINCT ON (e.ref) e.status, e.months FROM public.order_retention_events e
    WHERE e.order_id = p_order_id AND e.kind = 'storage_extension'
    ORDER BY e.ref, e.occurred_at DESC, e.created_at DESC, e.event_id DESC) x
  WHERE x.status = 'paid' AND x.months IS NOT NULL
$fn$;
REVOKE ALL ON FUNCTION public.paid_storage_months(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.paid_storage_months(uuid) TO service_role;

-- When a stored link may be erased: 90 days after its delivery was sent, plus every paid extension.
CREATE FUNCTION public.download_link_expiry(p_order_id uuid, p_dispatched_at timestamptz)
 RETURNS timestamptz LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $fn$
  SELECT p_dispatched_at + interval '90 days' + make_interval(months => public.paid_storage_months(p_order_id))
$fn$;
REVOKE ALL ON FUNCTION public.download_link_expiry(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.download_link_expiry(uuid, timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.download_link_protection(p_order_id uuid, p_delivery_id uuid)
 RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $fn$
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM (
        SELECT DISTINCT ON (e.ref) e.status FROM public.order_retention_events e
        WHERE e.order_id = p_order_id AND e.kind = 'dispute'
        ORDER BY e.ref, e.occurred_at DESC, e.created_at DESC, e.event_id DESC) x
      WHERE x.status IS NULL OR x.status NOT IN ('won', 'lost', 'warning_closed')) THEN 'dispute'
    WHEN (SELECT e.kind FROM public.order_retention_events e
          WHERE e.order_id = p_order_id AND e.kind IN ('hold_placed', 'hold_released')
          ORDER BY e.occurred_at DESC, e.created_at DESC, e.event_id DESC LIMIT 1) = 'hold_placed' THEN 'hold'
    WHEN EXISTS (
      SELECT 1 FROM (
        SELECT DISTINCT ON (e.ref) e.status FROM public.order_retention_events e
        WHERE e.order_id = p_order_id AND e.kind = 'refund'
        ORDER BY e.ref, e.occurred_at DESC, e.created_at DESC, e.event_id DESC) x
      WHERE x.status IS NULL OR x.status NOT IN ('succeeded', 'failed', 'canceled')) THEN 'refund'
    WHEN (SELECT d.status FROM public.order_deliveries d WHERE d.order_id = p_order_id
          ORDER BY d.staged_at DESC, d.id DESC LIMIT 1) NOT IN ('dispatched', 'downloaded') THEN 'correction'
    WHEN EXISTS (SELECT 1 FROM public.order_deliveries d WHERE d.id = p_delivery_id
                 AND d.download_link_received_at IS NOT NULL AND d.download_email_sent_at IS NULL) THEN 'delivery_issue'
    -- A paid storage extension that has not run out yet. A cancelled order changes nothing here.
    WHEN EXISTS (SELECT 1 FROM public.order_deliveries d WHERE d.id = p_delivery_id
                 AND public.download_link_expiry(d.order_id, d.dispatched_at) > now()) THEN 'storage_extension'
  END
$fn$;

CREATE OR REPLACE FUNCTION public.erase_expired_download_links(p_cutoff timestamptz, p_limit integer)
 RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $fn$
DECLARE
  v record;
  v_day date := (now() AT TIME ZONE 'UTC')::date;
  v_done integer;
  v_allow integer;
  v_erased integer := 0;
  v_remaining integer;
  v_protected integer;
BEGIN
  -- Safety floor: whatever the caller asks, a link is never erased before its own delivery is 90 days old.
  IF p_cutoff IS NULL OR p_cutoff > now() - interval '90 days' THEN
    RAISE EXCEPTION 'download links are kept for at least 90 days after the delivery was sent' USING ERRCODE = 'P0001';
  END IF;
  -- The day's run: locked, so two calls never count at once, and a retry continues the same total.
  INSERT INTO public.download_link_cleanup_runs (run_day) VALUES (v_day) ON CONFLICT (run_day) DO NOTHING;
  SELECT erased INTO STRICT v_done FROM public.download_link_cleanup_runs WHERE run_day = v_day FOR UPDATE;
  v_allow := LEAST(GREATEST(COALESCE(p_limit, 1), 1), 1000 - v_done);
  IF v_allow > 0 THEN
    FOR v IN
      SELECT l.delivery_id, d.order_id, d.delivery_version
      FROM public.delivery_download_links l JOIN public.order_deliveries d ON d.id = l.delivery_id
      WHERE l.url_ciphertext IS NOT NULL AND d.dispatched_at IS NOT NULL AND d.dispatched_at < p_cutoff
        AND public.download_link_protection(d.order_id, d.id) IS NULL
      ORDER BY d.dispatched_at, l.delivery_id
      LIMIT v_allow
      FOR UPDATE OF l SKIP LOCKED
    LOOP
      UPDATE public.delivery_download_links SET url_ciphertext = NULL, erased_at = now() WHERE delivery_id = v.delivery_id;
      INSERT INTO public.order_internal_notes (order_id, note) VALUES (v.order_id,
        'Delivery ' || v.delivery_version || ': the stored download link was permanently erased at the end of its retention period (90 days after the delivery was sent, plus any paid storage extension). The order and delivery records are unchanged.');
      v_erased := v_erased + 1;
    END LOOP;
  END IF;
  SELECT count(*) FILTER (WHERE public.download_link_protection(d.order_id, d.id) IS NULL),
         count(*) FILTER (WHERE public.download_link_protection(d.order_id, d.id) IS NOT NULL)
    INTO v_remaining, v_protected
    FROM public.delivery_download_links l JOIN public.order_deliveries d ON d.id = l.delivery_id
    WHERE l.url_ciphertext IS NOT NULL AND d.dispatched_at IS NOT NULL AND d.dispatched_at < p_cutoff;
  UPDATE public.download_link_cleanup_runs
    SET erased = erased + v_erased, batches = batches + 1, protected_seen = v_protected, last_batch_at = now()
    WHERE run_day = v_day;
  RETURN jsonb_build_object('erased', v_erased, 'remaining', v_remaining, 'protected', v_protected,
    'run_day', v_day::text, 'run_total', v_done + v_erased, 'limit_reached', v_done + v_erased >= 1000);
END $fn$;

-- Same routine as before, now also writing the link's expiry before and after the extension.
CREATE OR REPLACE FUNCTION public.record_storage_extension(p_order_reference text, p_email text, p_session_id text, p_stripe_event_id text, p_livemode boolean, p_months integer, p_amount_pence integer, p_occurred_at timestamptz)
 RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $fn$
DECLARE
  v_order uuid;
  v_email text;
  v_rows integer;
  v_original timestamptz;
BEGIN
  SELECT o.id, p.email INTO v_order, v_email
    FROM public.orders o JOIN public.photographers p ON p.id = o.photographer_id
    WHERE o.order_reference = p_order_reference FOR UPDATE OF o;
  IF NOT FOUND THEN RETURN 'order_not_found'; END IF;
  IF (lower(v_email) = lower(p_email)) IS NOT TRUE THEN RETURN 'email_mismatch'; END IF;

  -- The expiry of the order's stored link as it stands before this extension; none when no link is stored.
  SELECT public.download_link_expiry(v_order, d.dispatched_at) INTO v_original
    FROM public.order_deliveries d JOIN public.delivery_download_links l ON l.delivery_id = d.id
    WHERE d.order_id = v_order AND d.dispatched_at IS NOT NULL AND l.url_ciphertext IS NOT NULL
    ORDER BY d.dispatched_at DESC, d.id DESC LIMIT 1;

  INSERT INTO public.order_retention_events (order_id, kind, ref, status, occurred_at, event_id, source, livemode, months, amount_pence, original_expiry_at, revised_expiry_at)
  VALUES (v_order, 'storage_extension', p_session_id, 'paid', p_occurred_at, p_stripe_event_id, 'stripe', p_livemode, p_months, p_amount_pence,
          v_original, v_original + make_interval(months => p_months))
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

-- Records that an extension did not hold: failed, cancelled or refunded. From then on it grants no time.
CREATE FUNCTION public.record_storage_extension_outcome(p_session_id text, p_stripe_event_id text, p_livemode boolean, p_status text, p_occurred_at timestamptz)
 RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $fn$
DECLARE
  v_order uuid;
  v_months integer;
  v_amount integer;
  v_latest text;
  v_original timestamptz;
  v_rows integer;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('failed', 'canceled', 'refunded') THEN
    RAISE EXCEPTION 'unknown storage extension outcome' USING ERRCODE = 'P0001';
  END IF;
  SELECT e.order_id, e.months, e.amount_pence INTO v_order, v_months, v_amount FROM public.order_retention_events e
    WHERE e.kind = 'storage_extension' AND e.ref = p_session_id AND e.months IS NOT NULL
    ORDER BY e.occurred_at, e.created_at LIMIT 1;
  IF NOT FOUND THEN RETURN 'extension_not_found'; END IF;
  PERFORM 1 FROM public.orders WHERE id = v_order FOR UPDATE;

  SELECT e.status INTO v_latest FROM public.order_retention_events e
    WHERE e.kind = 'storage_extension' AND e.ref = p_session_id
    ORDER BY e.occurred_at DESC, e.created_at DESC, e.event_id DESC LIMIT 1;
  SELECT public.download_link_expiry(v_order, d.dispatched_at) INTO v_original
    FROM public.order_deliveries d JOIN public.delivery_download_links l ON l.delivery_id = d.id
    WHERE d.order_id = v_order AND d.dispatched_at IS NOT NULL AND l.url_ciphertext IS NOT NULL
    ORDER BY d.dispatched_at DESC, d.id DESC LIMIT 1;

  INSERT INTO public.order_retention_events (order_id, kind, ref, status, occurred_at, event_id, source, livemode, months, amount_pence, original_expiry_at, revised_expiry_at)
  VALUES (v_order, 'storage_extension', p_session_id, p_status, p_occurred_at, p_stripe_event_id, 'stripe', p_livemode, v_months, v_amount,
          v_original, CASE WHEN v_latest = 'paid' THEN v_original - make_interval(months => v_months) ELSE v_original END)
  ON CONFLICT (event_id) DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN RETURN 'duplicate'; END IF;

  UPDATE public.orders SET updated_at = now() WHERE id = v_order;
  RETURN 'recorded';
END $fn$;
REVOKE ALL ON FUNCTION public.record_storage_extension_outcome(text, text, boolean, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_storage_extension_outcome(text, text, boolean, text, timestamptz) TO service_role;