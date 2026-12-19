ALTER TABLE public.orders
  ADD COLUMN wedding_date date,
  ADD COLUMN project_name text,
  ADD COLUMN project_info_submitted_at timestamptz;

CREATE TABLE public.upload_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'revoked')),
  reason text NOT NULL CHECK (reason IN ('order_created', 'admin_issue')),
  issued_by uuid,
  expires_at timestamptz NOT NULL,
  email_sent_at timestamptz,
  opened_at timestamptz,
  completed_at timestamptz,
  completed_attempt_id uuid,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX upload_invitations_one_active_per_order ON public.upload_invitations (order_id) WHERE status = 'active';
CREATE INDEX upload_invitations_order_created_idx ON public.upload_invitations (order_id, created_at DESC);

CREATE TABLE public.upload_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invitation_id uuid NOT NULL REFERENCES public.upload_invitations(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  masv_package_id text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'reported', 'verified', 'extra', 'late', 'failed', 'abandoned')),
  file_count integer NOT NULL CHECK (file_count > 0),
  total_bytes bigint NOT NULL CHECK (total_bytes >= 0),
  started_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  reported_at timestamptz,
  verified_at timestamptz,
  last_checked_at timestamptz,
  failure_reason text
);
CREATE INDEX upload_attempts_invitation_started_idx ON public.upload_attempts (invitation_id, started_at DESC);
CREATE INDEX upload_attempts_order_idx ON public.upload_attempts (order_id);

CREATE TABLE public.upload_invitation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invitation_id uuid NOT NULL REFERENCES public.upload_invitations(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  event text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX upload_invitation_events_order_created_idx ON public.upload_invitation_events (order_id, created_at DESC);
CREATE INDEX upload_invitation_events_invitation_idx ON public.upload_invitation_events (invitation_id);

GRANT SELECT ON public.upload_invitations, public.upload_attempts, public.upload_invitation_events TO authenticated;
GRANT ALL ON public.upload_invitations, public.upload_attempts, public.upload_invitation_events TO service_role;

ALTER TABLE public.upload_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.upload_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.upload_invitation_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read upload invitations" ON public.upload_invitations FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY "Admins read upload attempts" ON public.upload_attempts FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
CREATE POLICY "Admins read upload invitation events" ON public.upload_invitation_events FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

CREATE TRIGGER upload_invitations_set_updated_at BEFORE UPDATE ON public.upload_invitations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Creates the one usable invitation for a paid order. An automatic issue never makes a second invitation;
-- an administrator's issue cancels the usable one first. Returns the new id, or null when nothing was created.
CREATE FUNCTION public.issue_upload_invitation(p_order_id uuid, p_token_hash text, p_expires_at timestamptz, p_reason text, p_issued_by uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_id uuid;
  v_old record;
BEGIN
  PERFORM 1 FROM public.orders WHERE id = p_order_id AND payment_status = 'paid' FOR UPDATE;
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
END $$;

-- Records what MASV's own confirmation means for one attempt. Only the first confirmed attempt of a usable
-- invitation counts: it uses the invitation up and moves the order on. Repeats answer with the first result.
CREATE FUNCTION public.record_upload_confirmation(p_attempt_id uuid, p_outcome text, p_completed_at timestamptz)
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
      workflow_status = CASE WHEN workflow_status = 'awaiting_file_upload' THEN 'awaiting_editing'::public.workflow_status ELSE workflow_status END
      WHERE id = v_invitation.order_id;
  END IF;
  INSERT INTO public.upload_invitation_events (invitation_id, order_id, event, detail)
    VALUES (v_invitation.id, v_invitation.order_id, CASE v_outcome WHEN 'verified' THEN 'completed' WHEN 'late' THEN 'completed_after_grace' ELSE 'extra_package' END, jsonb_build_object('attempt', p_attempt_id, 'package', v_attempt.masv_package_id));
  RETURN v_outcome;
END $$;

REVOKE ALL ON FUNCTION public.issue_upload_invitation(uuid, text, timestamptz, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_upload_confirmation(uuid, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_upload_invitation(uuid, text, timestamptz, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_upload_confirmation(uuid, text, timestamptz) TO service_role;