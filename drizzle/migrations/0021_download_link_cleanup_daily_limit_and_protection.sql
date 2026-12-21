-- One row per daily run. The run is identified by its UTC day, so a retry resumes the same count.
CREATE TABLE public.download_link_cleanup_runs (
  run_day date PRIMARY KEY,
  erased integer NOT NULL DEFAULT 0 CHECK (erased BETWEEN 0 AND 1000),
  batches integer NOT NULL DEFAULT 0 CHECK (batches >= 0),
  protected_seen integer NOT NULL DEFAULT 0 CHECK (protected_seen >= 0),
  started_at timestamptz NOT NULL DEFAULT now(),
  last_batch_at timestamptz
);
REVOKE ALL ON public.download_link_cleanup_runs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.download_link_cleanup_runs TO service_role;
ALTER TABLE public.download_link_cleanup_runs ENABLE ROW LEVEL SECURITY;

-- Why a stored link must be kept, or NULL when nothing protects it. Read only from recorded facts:
-- the retention history and the order's delivery records. Anything not clearly closed counts as open.
CREATE FUNCTION public.download_link_protection(p_order_id uuid, p_delivery_id uuid)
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
  END
$fn$;
REVOKE ALL ON FUNCTION public.download_link_protection(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.download_link_protection(uuid, uuid) TO service_role;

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
        'Delivery ' || v.delivery_version || ': the stored download link was permanently erased, 90 days after the delivery was sent. The order and delivery records are unchanged.');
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
REVOKE ALL ON FUNCTION public.erase_expired_download_links(timestamptz, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.erase_expired_download_links(timestamptz, integer) TO service_role;