CREATE TABLE public.order_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  delivery_version text NOT NULL CHECK (delivery_version ~ '^[A-Za-z0-9._-]{1,32}$'),
  photo_count integer NOT NULL CHECK (photo_count > 0),
  manifest_checksum text NOT NULL CHECK (manifest_checksum ~ '^[0-9a-f]{64}$'),
  recipient_email text NOT NULL,
  status text NOT NULL DEFAULT 'staged' CHECK (status IN ('staged', 'approved', 'rejected', 'superseded', 'dispatched', 'downloaded')),
  rejection_reason text,
  staged_at timestamptz NOT NULL DEFAULT now(),
  approved_at timestamptz,
  approved_by uuid,
  approval_nonce uuid,
  approval_payload text,
  approval_signature text,
  rejected_at timestamptz,
  rejected_by uuid,
  superseded_at timestamptz,
  masv_package_id text,
  masv_transfer_id text,
  dispatched_at timestamptz,
  downloaded_at timestamptz,
  masv_download_event jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_order_deliveries_version UNIQUE (order_id, delivery_version)
);

CREATE UNIQUE INDEX uq_order_deliveries_one_active ON public.order_deliveries (order_id) WHERE status IN ('staged', 'approved');
CREATE UNIQUE INDEX uq_order_deliveries_masv_package ON public.order_deliveries (masv_package_id) WHERE masv_package_id IS NOT NULL;
CREATE UNIQUE INDEX uq_order_deliveries_nonce ON public.order_deliveries (approval_nonce) WHERE approval_nonce IS NOT NULL;
CREATE INDEX idx_order_deliveries_status ON public.order_deliveries (status, staged_at);

GRANT SELECT ON public.order_deliveries TO authenticated;
GRANT ALL ON public.order_deliveries TO service_role;
ALTER TABLE public.order_deliveries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read order deliveries" ON public.order_deliveries FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

CREATE TRIGGER set_order_deliveries_updated_at BEFORE UPDATE ON public.order_deliveries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.engine_idempotency_keys (
  key text PRIMARY KEY,
  order_id uuid REFERENCES public.orders(id) ON DELETE CASCADE,
  http_method text NOT NULL,
  endpoint text NOT NULL,
  request_body_hash text NOT NULL,
  response_status integer NOT NULL,
  response_body jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_engine_idempotency_keys_order ON public.engine_idempotency_keys (order_id);
GRANT ALL ON public.engine_idempotency_keys TO service_role;
ALTER TABLE public.engine_idempotency_keys ENABLE ROW LEVEL SECURITY;

-- Stage a new version: the order and registered recipient must match, a version label is never reused,
-- and any earlier waiting or approved version stops being eligible.
CREATE FUNCTION public.engine_stage_delivery(p_order_id uuid, p_order_reference text, p_recipient_email text, p_delivery_version text, p_photo_count integer, p_manifest_checksum text)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  v_reference text;
  v_email text;
  v_superseded integer;
  v_id uuid;
  v_staged timestamptz;
BEGIN
  SELECT o.order_reference, p.email INTO v_reference, v_email
    FROM public.orders o JOIN public.photographers p ON p.id = o.photographer_id
    WHERE o.id = p_order_id FOR UPDATE OF o;
  IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'order_not_found'); END IF;
  IF v_reference <> p_order_reference THEN RETURN jsonb_build_object('outcome', 'order_mismatch'); END IF;
  IF lower(v_email) <> lower(p_recipient_email) THEN RETURN jsonb_build_object('outcome', 'recipient_mismatch'); END IF;
  IF EXISTS (SELECT 1 FROM public.order_deliveries WHERE order_id = p_order_id AND delivery_version = p_delivery_version) THEN
    RETURN jsonb_build_object('outcome', 'version_exists');
  END IF;

  UPDATE public.order_deliveries SET status = 'superseded', superseded_at = now()
    WHERE order_id = p_order_id AND status IN ('staged', 'approved');
  GET DIAGNOSTICS v_superseded = ROW_COUNT;

  INSERT INTO public.order_deliveries (order_id, delivery_version, photo_count, manifest_checksum, recipient_email)
    VALUES (p_order_id, p_delivery_version, p_photo_count, p_manifest_checksum, lower(v_email))
    RETURNING id, staged_at INTO v_id, v_staged;

  INSERT INTO public.order_internal_notes (order_id, note) VALUES (p_order_id,
    'Delivery ' || p_delivery_version || ' staged by the production engine (' || p_photo_count || ' photographs). Waiting for owner review.'
    || CASE WHEN v_superseded > 0 THEN ' ' || v_superseded || ' earlier version(s) superseded.' ELSE '' END);

  RETURN jsonb_build_object('outcome', 'staged', 'delivery_id', v_id, 'staged_at', v_staged, 'superseded', v_superseded);
END;
$$;

-- Owner approval: only a version still waiting for review, and only while the registered email is the one it was staged for.
CREATE FUNCTION public.approve_order_delivery(p_delivery_id uuid, p_admin_id uuid, p_nonce uuid, p_approved_at timestamptz, p_payload text, p_signature text)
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
  IF lower(v_email) <> v_delivery.recipient_email THEN RETURN jsonb_build_object('outcome', 'recipient_changed'); END IF;

  UPDATE public.order_deliveries
    SET status = 'approved', approved_at = p_approved_at, approved_by = p_admin_id, approval_nonce = p_nonce, approval_payload = p_payload, approval_signature = p_signature
    WHERE id = p_delivery_id;
  INSERT INTO public.order_internal_notes (order_id, author_id, note) VALUES (v_order, p_admin_id,
    'Delivery ' || v_delivery.delivery_version || ' approved and authorised for MASV delivery (' || v_delivery.photo_count || ' photographs, checksum ' || left(v_delivery.manifest_checksum, 12) || '…).');
  RETURN jsonb_build_object('outcome', 'approved');
END;
$$;

-- Owner rejection, or withdrawal of an approval that has not been used yet.
CREATE FUNCTION public.reject_order_delivery(p_delivery_id uuid, p_admin_id uuid, p_reason text)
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

  UPDATE public.order_deliveries SET status = 'rejected', rejected_at = now(), rejected_by = p_admin_id, rejection_reason = NULLIF(btrim(p_reason), '')
    WHERE id = p_delivery_id;
  INSERT INTO public.order_internal_notes (order_id, author_id, note) VALUES (v_order, p_admin_id,
    'Delivery ' || v_delivery.delivery_version || CASE WHEN v_delivery.status = 'approved' THEN ' approval withdrawn and delivery rejected.' ELSE ' rejected.' END
    || CASE WHEN NULLIF(btrim(p_reason), '') IS NOT NULL THEN ' Reason: ' || btrim(p_reason) ELSE '' END);
  RETURN jsonb_build_object('outcome', 'rejected');
END;
$$;

-- MASV package finalised and sent: uses up the approval and moves the order to Delivered, never to Completed.
CREATE FUNCTION public.engine_mark_dispatched(p_order_id uuid, p_delivery_version text, p_nonce uuid, p_manifest_checksum text, p_masv_package_id text, p_masv_transfer_id text)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  v_delivery public.order_deliveries%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'order_not_found'); END IF;
  SELECT * INTO v_delivery FROM public.order_deliveries WHERE order_id = p_order_id AND delivery_version = p_delivery_version FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'delivery_not_found'); END IF;
  IF v_delivery.status IN ('dispatched', 'downloaded') AND v_delivery.approval_nonce = p_nonce AND v_delivery.masv_package_id = p_masv_package_id THEN
    RETURN jsonb_build_object('outcome', 'already_dispatched', 'dispatched_at', v_delivery.dispatched_at);
  END IF;
  IF v_delivery.status <> 'approved' THEN RETURN jsonb_build_object('outcome', 'not_approved', 'status', v_delivery.status); END IF;
  IF v_delivery.approval_nonce IS DISTINCT FROM p_nonce THEN RETURN jsonb_build_object('outcome', 'nonce_mismatch'); END IF;
  IF v_delivery.manifest_checksum <> p_manifest_checksum THEN RETURN jsonb_build_object('outcome', 'checksum_mismatch'); END IF;
  IF EXISTS (SELECT 1 FROM public.order_deliveries WHERE masv_package_id = p_masv_package_id) THEN
    RETURN jsonb_build_object('outcome', 'package_in_use');
  END IF;

  UPDATE public.order_deliveries SET status = 'dispatched', masv_package_id = p_masv_package_id, masv_transfer_id = p_masv_transfer_id, dispatched_at = now()
    WHERE id = v_delivery.id;
  UPDATE public.orders
    SET workflow_status = CASE WHEN workflow_status < 'delivered' THEN 'delivered'::public.workflow_status ELSE workflow_status END,
        delivered_at = COALESCE(delivered_at, now())
    WHERE id = p_order_id;
  INSERT INTO public.order_internal_notes (order_id, note) VALUES (p_order_id,
    'Delivery ' || p_delivery_version || ' sent: MASV package ' || p_masv_package_id || ' finalised by the production engine. Download not yet confirmed.');
  RETURN jsonb_build_object('outcome', 'dispatched', 'dispatched_at', now());
END;
$$;

-- Verified MASV download: the only engine event that moves an order to Completed.
CREATE FUNCTION public.engine_mark_downloaded(p_order_id uuid, p_delivery_version text, p_masv_package_id text, p_evidence jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  v_delivery public.order_deliveries%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'order_not_found'); END IF;
  SELECT * INTO v_delivery FROM public.order_deliveries WHERE order_id = p_order_id AND delivery_version = p_delivery_version FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'delivery_not_found'); END IF;
  IF v_delivery.status = 'downloaded' AND v_delivery.masv_package_id = p_masv_package_id THEN
    RETURN jsonb_build_object('outcome', 'already_downloaded', 'downloaded_at', v_delivery.downloaded_at);
  END IF;
  IF v_delivery.status <> 'dispatched' THEN RETURN jsonb_build_object('outcome', 'not_dispatched', 'status', v_delivery.status); END IF;
  IF v_delivery.masv_package_id <> p_masv_package_id THEN RETURN jsonb_build_object('outcome', 'package_mismatch'); END IF;

  UPDATE public.order_deliveries SET status = 'downloaded', downloaded_at = now(), masv_download_event = p_evidence WHERE id = v_delivery.id;
  UPDATE public.orders SET workflow_status = 'completed' WHERE id = p_order_id AND workflow_status < 'completed';
  INSERT INTO public.order_internal_notes (order_id, note) VALUES (p_order_id,
    'Delivery ' || p_delivery_version || ' downloaded: MASV confirmed the photographer downloaded package ' || p_masv_package_id || '. Order completed.');
  RETURN jsonb_build_object('outcome', 'downloaded', 'downloaded_at', now());
END;
$$;

REVOKE ALL ON FUNCTION public.engine_stage_delivery(uuid, text, text, text, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.approve_order_delivery(uuid, uuid, uuid, timestamptz, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reject_order_delivery(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.engine_mark_dispatched(uuid, text, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.engine_mark_downloaded(uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.engine_stage_delivery(uuid, text, text, text, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.approve_order_delivery(uuid, uuid, uuid, timestamptz, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.reject_order_delivery(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.engine_mark_dispatched(uuid, text, uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.engine_mark_downloaded(uuid, text, text, jsonb) TO service_role;