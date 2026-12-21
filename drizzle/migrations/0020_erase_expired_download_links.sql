CREATE FUNCTION public.erase_expired_download_links(p_cutoff timestamptz, p_limit integer)
 RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $fn$
DECLARE
  v record;
  v_erased integer := 0;
  v_remaining integer;
BEGIN
  -- Safety floor: whatever the caller asks, a link is never erased before its own delivery is 90 days old.
  IF p_cutoff IS NULL OR p_cutoff > now() - interval '90 days' THEN
    RAISE EXCEPTION 'download links are kept for at least 90 days after the delivery was sent' USING ERRCODE = 'P0001';
  END IF;
  FOR v IN
    SELECT l.delivery_id, d.order_id, d.delivery_version
    FROM public.delivery_download_links l JOIN public.order_deliveries d ON d.id = l.delivery_id
    WHERE l.url_ciphertext IS NOT NULL AND d.dispatched_at IS NOT NULL AND d.dispatched_at < p_cutoff
    ORDER BY d.dispatched_at, l.delivery_id
    LIMIT GREATEST(COALESCE(p_limit, 1), 1)
    FOR UPDATE OF l SKIP LOCKED
  LOOP
    UPDATE public.delivery_download_links SET url_ciphertext = NULL, erased_at = now() WHERE delivery_id = v.delivery_id;
    INSERT INTO public.order_internal_notes (order_id, note) VALUES (v.order_id,
      'Delivery ' || v.delivery_version || ': the stored download link was permanently erased, 90 days after the delivery was sent. The order and delivery records are unchanged.');
    v_erased := v_erased + 1;
  END LOOP;
  SELECT count(*) INTO v_remaining
    FROM public.delivery_download_links l JOIN public.order_deliveries d ON d.id = l.delivery_id
    WHERE l.url_ciphertext IS NOT NULL AND d.dispatched_at IS NOT NULL AND d.dispatched_at < p_cutoff;
  RETURN jsonb_build_object('erased', v_erased, 'remaining', v_remaining);
END $fn$;
REVOKE ALL ON FUNCTION public.erase_expired_download_links(timestamptz, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.erase_expired_download_links(timestamptz, integer) TO service_role;