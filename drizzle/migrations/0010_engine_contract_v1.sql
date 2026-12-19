ALTER TABLE public.order_deliveries
  ADD COLUMN qc jsonb,
  ADD COLUMN approval_kid text,
  ADD COLUMN approval_expires_at timestamptz,
  ADD COLUMN rejection_nonce uuid,
  ADD COLUMN rejection_payload text,
  ADD COLUMN rejection_signature text,
  ADD COLUMN rejection_kid text,
  ADD COLUMN engine_outcomes jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.order_deliveries DROP CONSTRAINT order_deliveries_status_check;
ALTER TABLE public.order_deliveries ADD CONSTRAINT order_deliveries_status_check
  CHECK (status IN ('staged', 'approved', 'approval_invalid', 'rejected', 'superseded', 'dispatched', 'downloaded'));
CREATE UNIQUE INDEX uq_order_deliveries_rejection_nonce ON public.order_deliveries (rejection_nonce) WHERE rejection_nonce IS NOT NULL;
CREATE INDEX idx_orders_updated_at_id ON public.orders (updated_at, id);

-- Request codes already used by the engine. A request is only valid for five minutes either side of now,
-- so older codes can never be accepted again and are cleared as new ones arrive.
CREATE TABLE public.engine_request_nonces (
  nonce text PRIMARY KEY,
  seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_engine_request_nonces_seen_at ON public.engine_request_nonces (seen_at);
GRANT ALL ON public.engine_request_nonces TO service_role;
ALTER TABLE public.engine_request_nonces ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.engine_claim_nonce(p_nonce text)
RETURNS boolean LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  v_rows integer;
BEGIN
  DELETE FROM public.engine_request_nonces WHERE seen_at < now() - interval '30 minutes';
  INSERT INTO public.engine_request_nonces (nonce) VALUES (p_nonce) ON CONFLICT (nonce) DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows = 1;
END;
$$;

-- A change to the photographer's details counts as a change to their orders.
CREATE FUNCTION public.touch_orders_for_photographer()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  UPDATE public.orders SET updated_at = now() WHERE photographer_id = NEW.id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER photographers_touch_orders AFTER UPDATE OF name, business_name, email ON public.photographers
  FOR EACH ROW WHEN (OLD.name IS DISTINCT FROM NEW.name OR OLD.business_name IS DISTINCT FROM NEW.business_name OR OLD.email IS DISTINCT FROM NEW.email)
  EXECUTE FUNCTION public.touch_orders_for_photographer();

-- Order change feed: ordered by (changed_at to the millisecond, order id). Rows changed in the last three
-- seconds wait for the next call, so a save still in progress can never be skipped. The customer's email
-- is included only for paid orders.
CREATE FUNCTION public.engine_order_changes(p_after_changed_at timestamptz, p_after_order_id uuid, p_limit integer)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT COALESCE(jsonb_agg(s.item ORDER BY s.t, s.id), '[]'::jsonb) FROM (
    SELECT date_trunc('milliseconds', o.updated_at) AS t, o.id,
      jsonb_build_object(
        'order_id', o.id, 'order_reference', o.order_reference, 'package_name', o.package_name,
        'photograph_count', o.photograph_count, 'payment_status', o.payment_status, 'workflow_status', o.workflow_status,
        'stripe_payment_reference', o.stripe_payment_reference, 'business_name', p.business_name, 'name', p.name,
        'created_at', to_char(o.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'changed_at', to_char(o.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'has_dispatched_delivery', EXISTS (SELECT 1 FROM public.order_deliveries d WHERE d.order_id = o.id AND d.status IN ('dispatched', 'downloaded'))
      ) || CASE WHEN o.payment_status = 'paid' THEN jsonb_build_object('email', p.email) ELSE '{}'::jsonb END AS item
    FROM public.orders o JOIN public.photographers p ON p.id = o.photographer_id
    WHERE o.updated_at < now() - interval '3 seconds'
      AND (p_after_changed_at IS NULL OR (date_trunc('milliseconds', o.updated_at), o.id) > (p_after_changed_at, p_after_order_id))
    ORDER BY 1, 2
    LIMIT GREATEST(p_limit, 1)
  ) s
$$;

-- Stage a new version. The same version with the same file list is a harmless repeat; with a different
-- file list it is a conflict. Any earlier waiting or approved version stops being eligible.
DROP FUNCTION public.engine_stage_delivery(uuid, text, text, text, integer, text);
CREATE FUNCTION public.engine_stage_delivery(p_order_id uuid, p_order_reference text, p_recipient_email text, p_delivery_version text, p_photo_count integer, p_manifest_checksum text, p_qc jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  v_reference text;
  v_email text;
  v_existing text;
  v_superseded integer;
  v_id uuid;
BEGIN
  SELECT o.order_reference, p.email INTO v_reference, v_email
    FROM public.orders o JOIN public.photographers p ON p.id = o.photographer_id
    WHERE o.id = p_order_id FOR UPDATE OF o;
  IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'order_not_found'); END IF;
  IF v_reference <> p_order_reference THEN RETURN jsonb_build_object('outcome', 'order_mismatch'); END IF;
  IF lower(btrim(v_email)) <> lower(btrim(p_recipient_email)) THEN RETURN jsonb_build_object('outcome', 'recipient_mismatch'); END IF;
  SELECT manifest_checksum INTO v_existing FROM public.order_deliveries WHERE order_id = p_order_id AND delivery_version = p_delivery_version;
  IF FOUND THEN
    RETURN jsonb_build_object('outcome', CASE WHEN v_existing = p_manifest_checksum THEN 'version_exists' ELSE 'version_conflict' END);
  END IF;

  UPDATE public.order_deliveries SET status = 'superseded', superseded_at = now()
    WHERE order_id = p_order_id AND status IN ('staged', 'approved');
  GET DIAGNOSTICS v_superseded = ROW_COUNT;

  INSERT INTO public.order_deliveries (order_id, delivery_version, photo_count, manifest_checksum, recipient_email, qc)
    VALUES (p_order_id, p_delivery_version, p_photo_count, p_manifest_checksum, p_recipient_email, p_qc)
    RETURNING id INTO v_id;

  INSERT INTO public.order_internal_notes (order_id, note) VALUES (p_order_id,
    'Delivery ' || p_delivery_version || ' staged by the production engine (' || p_photo_count || ' photographs). Waiting for owner review.'
    || CASE WHEN v_superseded > 0 THEN ' ' || v_superseded || ' earlier version(s) superseded.' ELSE '' END);

  RETURN jsonb_build_object('outcome', 'staged', 'delivery_id', v_id, 'superseded', v_superseded);
END;
$$;

-- Owner approval: only a version still waiting for review, and only while the registered email is the one it was staged for.
DROP FUNCTION public.approve_order_delivery(uuid, uuid, uuid, timestamptz, text, text);
CREATE FUNCTION public.approve_order_delivery(p_delivery_id uuid, p_admin_id uuid, p_nonce uuid, p_approved_at timestamptz, p_expires_at timestamptz, p_kid text, p_payload text, p_signature text)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  v_order uuid;
  v_delivery public.order_deliveries%ROWTYPE;
  v_email text;
BEGIN
  SELECT order_id INTO v_order FROM public.order_deliveries WHERE id = p_delivery_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'not_found'); END IF;
  SELECT p.email INTO v_email FROM public.orders o JOIN public.photographers p ON p.id = o.photographer_id WHERE o.id = v_order FOR UPDATE OF o;
  SELECT * INTO v_delivery FROM public.order_deliveries WHERE id = p_delivery_id FOR UPDATE;
  IF v_delivery.status <> 'staged' THEN RETURN jsonb_build_object('outcome', 'not_staged', 'status', v_delivery.status); END IF;
  IF lower(btrim(v_email)) <> lower(btrim(v_delivery.recipient_email)) THEN RETURN jsonb_build_object('outcome', 'recipient_changed'); END IF;

  UPDATE public.order_deliveries
    SET status = 'approved', approved_at = p_approved_at, approved_by = p_admin_id, approval_nonce = p_nonce, approval_expires_at = p_expires_at,
        approval_kid = p_kid, approval_payload = p_payload, approval_signature = p_signature
    WHERE id = p_delivery_id;
  INSERT INTO public.order_internal_notes (order_id, author_id, note) VALUES (v_order, p_admin_id,
    'Delivery ' || v_delivery.delivery_version || ' approved and authorised for MASV delivery (' || v_delivery.photo_count || ' photographs, checksum ' || left(v_delivery.manifest_checksum, 12) || '…). The approval is valid for 72 hours.');
  RETURN jsonb_build_object('outcome', 'approved');
END;
$$;

-- Owner rejection, or withdrawal of an approval that has not been used yet. The signed rejection is kept
-- so the engine can verify it exactly as it verifies an approval.
DROP FUNCTION public.reject_order_delivery(uuid, uuid, text);
CREATE FUNCTION public.reject_order_delivery(p_delivery_id uuid, p_admin_id uuid, p_reason text, p_nonce uuid, p_rejected_at timestamptz, p_kid text, p_payload text, p_signature text)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  v_order uuid;
  v_delivery public.order_deliveries%ROWTYPE;
BEGIN
  SELECT order_id INTO v_order FROM public.order_deliveries WHERE id = p_delivery_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'not_found'); END IF;
  PERFORM 1 FROM public.orders WHERE id = v_order FOR UPDATE;
  SELECT * INTO v_delivery FROM public.order_deliveries WHERE id = p_delivery_id FOR UPDATE;
  IF v_delivery.status NOT IN ('staged', 'approved') THEN RETURN jsonb_build_object('outcome', 'not_active', 'status', v_delivery.status); END IF;

  UPDATE public.order_deliveries
    SET status = 'rejected', rejected_at = p_rejected_at, rejected_by = p_admin_id, rejection_reason = NULLIF(btrim(p_reason), ''),
        rejection_nonce = p_nonce, rejection_kid = p_kid, rejection_payload = p_payload, rejection_signature = p_signature
    WHERE id = p_delivery_id;
  INSERT INTO public.order_internal_notes (order_id, author_id, note) VALUES (v_order, p_admin_id,
    'Delivery ' || v_delivery.delivery_version || CASE WHEN v_delivery.status = 'approved' THEN ' approval withdrawn and delivery rejected.' ELSE ' rejected.' END
    || CASE WHEN NULLIF(btrim(p_reason), '') IS NOT NULL THEN ' Reason: ' || btrim(p_reason) ELSE '' END);
  RETURN jsonb_build_object('outcome', 'rejected');
END;
$$;

-- Decisions the engine has not acknowledged yet. An approval is handed out only while its version is
-- still the approved one; a rejection is handed out until the engine confirms it has seen it.
CREATE FUNCTION public.engine_pending_decisions()
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT COALESCE(jsonb_agg(s.item ORDER BY s.staged_at, s.id), '[]'::jsonb) FROM (
    SELECT d.staged_at, d.id, jsonb_strip_nulls(jsonb_build_object(
      'order_id', d.order_id, 'order_reference', o.order_reference, 'delivery_version', d.delivery_version,
      'approval', CASE WHEN d.status = 'approved' AND d.approval_payload IS NOT NULL AND NOT (d.engine_outcomes ? d.approval_nonce::text)
        THEN jsonb_build_object('envelope', jsonb_build_object('format', 'orvell-approval/1', 'kid', d.approval_kid, 'payload', d.approval_payload, 'signature', d.approval_signature)) END,
      'rejection', CASE WHEN d.rejection_payload IS NOT NULL AND NOT (d.engine_outcomes ? d.rejection_nonce::text)
        THEN jsonb_build_object('envelope', jsonb_build_object('format', 'orvell-approval/1', 'kid', d.rejection_kid, 'payload', d.rejection_payload, 'signature', d.rejection_signature)) END
    )) AS item
    FROM public.order_deliveries d JOIN public.orders o ON o.id = d.order_id
    WHERE (d.status = 'approved' AND d.approval_payload IS NOT NULL AND NOT (d.engine_outcomes ? d.approval_nonce::text))
       OR (d.rejection_payload IS NOT NULL AND NOT (d.engine_outcomes ? d.rejection_nonce::text))
  ) s
$$;

-- The engine's answer to a decision. "refused" against an approval that is still in force cancels it.
CREATE FUNCTION public.engine_record_decision_outcome(p_order_id uuid, p_delivery_version text, p_nonce text, p_outcome text, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  v_delivery public.order_deliveries%ROWTYPE;
  v_nonce text;
  v_invalidated boolean := false;
BEGIN
  PERFORM 1 FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'order_not_found'); END IF;
  SELECT * INTO v_delivery FROM public.order_deliveries WHERE order_id = p_order_id AND delivery_version = p_delivery_version FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'delivery_not_found'); END IF;
  v_nonce := COALESCE(NULLIF(p_nonce, ''), v_delivery.approval_nonce::text, v_delivery.rejection_nonce::text, 'none');
  v_invalidated := p_outcome = 'refused' AND v_delivery.status = 'approved';

  UPDATE public.order_deliveries
    SET engine_outcomes = engine_outcomes || jsonb_build_object(v_nonce, jsonb_build_object('outcome', p_outcome, 'reason', p_reason, 'recorded_at', now())),
        status = CASE WHEN v_invalidated THEN 'approval_invalid' ELSE status END
    WHERE id = v_delivery.id;
  IF v_invalidated THEN
    INSERT INTO public.order_internal_notes (order_id, note) VALUES (p_order_id,
      'Delivery ' || p_delivery_version || ': the production engine refused the approval, so nothing was sent.'
      || CASE WHEN NULLIF(btrim(COALESCE(p_reason, '')), '') IS NOT NULL THEN ' Reason: ' || left(btrim(p_reason), 300) ELSE '' END);
  END IF;
  RETURN jsonb_build_object('outcome', 'recorded', 'invalidated', v_invalidated);
END;
$$;

REVOKE ALL ON FUNCTION public.engine_claim_nonce(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.touch_orders_for_photographer() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.engine_order_changes(timestamptz, uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.engine_stage_delivery(uuid, text, text, text, integer, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.approve_order_delivery(uuid, uuid, uuid, timestamptz, timestamptz, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reject_order_delivery(uuid, uuid, text, uuid, timestamptz, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.engine_pending_decisions() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.engine_record_decision_outcome(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.engine_claim_nonce(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.engine_order_changes(timestamptz, uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.engine_stage_delivery(uuid, text, text, text, integer, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.approve_order_delivery(uuid, uuid, uuid, timestamptz, timestamptz, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.reject_order_delivery(uuid, uuid, text, uuid, timestamptz, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.engine_pending_decisions() TO service_role;
GRANT EXECUTE ON FUNCTION public.engine_record_decision_outcome(uuid, text, text, text, text) TO service_role;