-- The download link the production engine hands over for a dispatched delivery. The address grants access to
-- the customer's photographs, so only an encrypted copy is kept, in a table no browser role can read.
CREATE TABLE public.delivery_download_links (
  delivery_id uuid PRIMARY KEY REFERENCES public.order_deliveries(id) ON DELETE CASCADE,
  link_id text NOT NULL UNIQUE,
  url_ciphertext text,
  url_fingerprint text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  erased_at timestamptz
);
REVOKE ALL ON public.delivery_download_links FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.delivery_download_links TO service_role;
ALTER TABLE public.delivery_download_links ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.order_deliveries
  ADD COLUMN download_link_received_at timestamptz,
  ADD COLUMN download_email_sent_at timestamptz;

CREATE FUNCTION public.engine_record_download_link(p_order_id uuid, p_delivery_version text, p_masv_package_id text, p_link_id text, p_url_ciphertext text, p_url_fingerprint text)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  v_delivery public.order_deliveries%ROWTYPE;
  v_link public.delivery_download_links%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'order_not_found'); END IF;
  SELECT * INTO v_delivery FROM public.order_deliveries WHERE order_id = p_order_id AND delivery_version = p_delivery_version FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'delivery_not_found'); END IF;
  IF v_delivery.status NOT IN ('dispatched', 'downloaded') THEN RETURN jsonb_build_object('outcome', 'not_dispatched'); END IF;
  IF v_delivery.masv_package_id IS DISTINCT FROM p_masv_package_id THEN RETURN jsonb_build_object('outcome', 'package_mismatch'); END IF;

  SELECT * INTO v_link FROM public.delivery_download_links WHERE delivery_id = v_delivery.id;
  IF FOUND THEN
    IF v_link.link_id = p_link_id AND v_link.url_fingerprint = p_url_fingerprint THEN
      RETURN jsonb_build_object('outcome', 'already_received', 'delivery_id', v_delivery.id, 'emailed', v_delivery.download_email_sent_at IS NOT NULL);
    END IF;
    RETURN jsonb_build_object('outcome', 'link_conflict');
  END IF;
  -- A first link is taken only while the delivery is still waiting to be downloaded.
  IF v_delivery.status <> 'dispatched' THEN RETURN jsonb_build_object('outcome', 'not_dispatched'); END IF;
  IF EXISTS (SELECT 1 FROM public.delivery_download_links WHERE link_id = p_link_id) THEN
    RETURN jsonb_build_object('outcome', 'link_conflict');
  END IF;

  INSERT INTO public.delivery_download_links (delivery_id, link_id, url_ciphertext, url_fingerprint)
    VALUES (v_delivery.id, p_link_id, p_url_ciphertext, p_url_fingerprint);
  UPDATE public.order_deliveries SET download_link_received_at = now() WHERE id = v_delivery.id;
  INSERT INTO public.order_internal_notes (order_id, note) VALUES (p_order_id,
    'Delivery ' || p_delivery_version || ': the production engine handed over the download link for the delivery email.');
  RETURN jsonb_build_object('outcome', 'received', 'delivery_id', v_delivery.id);
END;
$$;
REVOKE ALL ON FUNCTION public.engine_record_download_link(uuid, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.engine_record_download_link(uuid, text, text, text, text, text) TO service_role;

-- A confirmed customer upload moves the order to "Files received".
CREATE OR REPLACE FUNCTION public.record_upload_confirmation(p_attempt_id uuid, p_outcome text, p_completed_at timestamptz)
RETURNS text LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_attempt public.upload_attempts%ROWTYPE;
  v_invitation public.upload_invitations%ROWTYPE;
  v_outcome text := p_outcome;
BEGIN
  IF p_outcome NOT IN ('verified', 'late') THEN
    RAISE EXCEPTION 'unknown outcome' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_attempt FROM public.upload_attempts WHERE id = p_attempt_id;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  SELECT * INTO v_invitation FROM public.upload_invitations WHERE id = v_attempt.invitation_id FOR UPDATE;
  SELECT * INTO v_attempt FROM public.upload_attempts WHERE id = p_attempt_id FOR UPDATE;
  IF v_attempt.status IN ('verified', 'extra', 'late') THEN RETURN v_attempt.status; END IF;
  IF v_invitation.status <> 'active' THEN v_outcome := 'extra'; END IF;

  UPDATE public.upload_attempts SET status = v_outcome, verified_at = now(), last_checked_at = now() WHERE id = p_attempt_id;
  IF v_outcome = 'verified' THEN
    UPDATE public.upload_invitations SET status = 'completed', completed_at = p_completed_at, completed_attempt_id = p_attempt_id WHERE id = v_invitation.id;
    UPDATE public.upload_attempts SET status = 'abandoned' WHERE invitation_id = v_invitation.id AND id <> p_attempt_id AND status = 'started';
    UPDATE public.orders SET
      upload_received_at = COALESCE(upload_received_at, p_completed_at),
      workflow_status = CASE WHEN workflow_status = 'awaiting_file_upload' THEN 'files_received'::public.workflow_status ELSE workflow_status END
      WHERE id = v_invitation.order_id;
  END IF;
  INSERT INTO public.upload_invitation_events (invitation_id, order_id, event, detail)
    VALUES (v_invitation.id, v_invitation.order_id, CASE v_outcome WHEN 'verified' THEN 'completed' WHEN 'late' THEN 'completed_after_grace' ELSE 'extra_package' END, jsonb_build_object('attempt', p_attempt_id, 'package', v_attempt.masv_package_id));
  RETURN v_outcome;
END $$;