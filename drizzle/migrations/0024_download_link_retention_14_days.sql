-- ORVELL Studio: download-link retention 90 -> 14 days (owner policy, 22 December 2026).
-- FOR LOVABLE TO APPLY AS ONE NEW MIGRATION. Not applied. Do not hand-copy into drizzle/migrations.
--
-- Rules:
-- * A delivery sent ON OR AFTER the moment this migration runs: its link is kept 14 days after it was sent,
--   plus every paid storage extension.
-- * A delivery sent BEFORE this migration: keeps the 90 days it was sold with (plus paid extensions). Nothing
--   that customers already have is shortened.
-- * Erasing stays exactly as before otherwise: daily limit, protections (dispute, hold, refund, correction,
--   delivery issue), paid extensions, the sealed (encrypted) link itself and who can read it are unchanged.

-- 1. The moment the 14-day rule starts. One row, written once, never changed.
CREATE TABLE public.download_link_retention_policy (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  fourteen_day_rule_from timestamptz NOT NULL DEFAULT now(),
  legacy_days integer NOT NULL DEFAULT 90 CHECK (legacy_days = 90),
  retention_days integer NOT NULL DEFAULT 14 CHECK (retention_days = 14)
);
INSERT INTO public.download_link_retention_policy DEFAULT VALUES;
REVOKE ALL ON public.download_link_retention_policy FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.download_link_retention_policy TO service_role;
ALTER TABLE public.download_link_retention_policy ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER download_link_retention_policy_fixed BEFORE UPDATE OR DELETE ON public.download_link_retention_policy
  FOR EACH ROW EXECUTE FUNCTION public.refuse_history_change();

-- 2. Base retention for one delivery: 14 days, or 90 for deliveries sent before the rule started.
CREATE FUNCTION public.download_link_base_days(p_dispatched_at timestamptz)
 RETURNS integer LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $fn$
  SELECT CASE WHEN p_dispatched_at < p.fourteen_day_rule_from THEN p.legacy_days ELSE p.retention_days END
  FROM public.download_link_retention_policy p
$fn$;
REVOKE ALL ON FUNCTION public.download_link_base_days(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.download_link_base_days(timestamptz) TO service_role;

-- 3. When a stored link may be erased (same signature, same grants as before).
CREATE OR REPLACE FUNCTION public.download_link_expiry(p_order_id uuid, p_dispatched_at timestamptz)
 RETURNS timestamptz LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $fn$
  SELECT p_dispatched_at + make_interval(days => public.download_link_base_days(p_dispatched_at))
         + make_interval(months => public.paid_storage_months(p_order_id))
$fn$;

-- 4. Protection: the last rule now covers every link still inside its retention period (14 days, a legacy
--    90 days, or a paid extension). Labels: 'storage_extension' when months were paid, else 'retention_period'.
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
    WHEN EXISTS (SELECT 1 FROM public.order_deliveries d WHERE d.id = p_delivery_id
                 AND public.download_link_expiry(d.order_id, d.dispatched_at) > now()) THEN
      CASE WHEN public.paid_storage_months(p_order_id) > 0 THEN 'storage_extension' ELSE 'retention_period' END
  END
$fn$;

-- 5. The daily cleanup: floor 14 days (was 90). Legacy and extended links stay protected by rule 4.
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
  -- Safety floor: whatever the caller asks, a link is never erased before its own delivery is 14 days old.
  IF p_cutoff IS NULL OR p_cutoff > now() - interval '14 days' THEN
    RAISE EXCEPTION 'download links are kept for at least 14 days after the delivery was sent' USING ERRCODE = 'P0001';
  END IF;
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
        'Delivery ' || v.delivery_version || ': the stored download link was permanently erased at the end of its retention period (14 days after the delivery was sent, or 90 days for deliveries sent before the 14-day rule, plus any paid storage extension). The order and delivery records are unchanged.');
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

-- 6. The customer's own link expiry, for the account page. Only for the signed-in photographer's own order;
--    otherwise NULL. Returns a date only: never the link, the ciphertext or anything else.
CREATE FUNCTION public.customer_download_expiry(p_order_id uuid)
 RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $fn$
  SELECT public.download_link_expiry(d.order_id, d.dispatched_at)
  FROM public.order_deliveries d
  JOIN public.orders o ON o.id = d.order_id
  JOIN public.photographers p ON p.id = o.photographer_id
  WHERE d.order_id = p_order_id AND d.dispatched_at IS NOT NULL AND d.status IN ('dispatched', 'downloaded')
    AND p.user_id IS NOT NULL AND p.user_id = (SELECT auth.uid())
  ORDER BY d.dispatched_at DESC, d.id DESC
  LIMIT 1
$fn$;
REVOKE ALL ON FUNCTION public.customer_download_expiry(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_download_expiry(uuid) TO authenticated, service_role;
