CREATE TABLE public.order_ai_objections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id),
  objected boolean NOT NULL,
  policy_version text NOT NULL CHECK (policy_version ~ '^[A-Za-z0-9._-]{1,32}$'),
  source text NOT NULL CHECK (source IN ('customer','admin')),
  actor_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_ai_objections_order_recorded_idx ON public.order_ai_objections (order_id, recorded_at);

REVOKE ALL ON public.order_ai_objections FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.order_ai_objections TO authenticated;
GRANT ALL ON public.order_ai_objections TO service_role;

ALTER TABLE public.order_ai_objections ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins and order owners can read AI objections" ON public.order_ai_objections
  FOR SELECT TO authenticated
  USING (
    (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
    OR order_id IN (
      SELECT o.id FROM public.orders o JOIN public.photographers p ON p.id = o.photographer_id
      WHERE p.user_id = (SELECT auth.uid())
    )
  );

CREATE TRIGGER order_ai_objections_append_only BEFORE UPDATE OR DELETE ON public.order_ai_objections
  FOR EACH ROW EXECUTE FUNCTION public.refuse_history_change();

CREATE FUNCTION public.record_ai_objection(p_order_id uuid, p_actor_id uuid, p_objected boolean, p_policy_version text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner uuid;
  v_source text;
  v_latest boolean;
BEGIN
  -- Lock the order so two submissions for it are decided one after the other.
  PERFORM 1 FROM public.orders o WHERE o.id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'order_not_found';
  END IF;

  SELECT p.user_id INTO v_owner
  FROM public.orders o JOIN public.photographers p ON p.id = o.photographer_id
  WHERE o.id = p_order_id;

  IF p_actor_id IS NOT NULL AND public.has_role(p_actor_id, 'admin'::public.app_role) THEN
    v_source := 'admin';
  ELSIF p_actor_id IS NOT NULL AND v_owner IS NOT NULL AND v_owner = p_actor_id THEN
    v_source := 'customer';
  ELSE
    RETURN 'forbidden';
  END IF;

  SELECT a.objected INTO v_latest
  FROM public.order_ai_objections a
  WHERE a.order_id = p_order_id
  ORDER BY a.recorded_at DESC, a.id DESC
  LIMIT 1;

  IF FOUND AND v_latest = p_objected THEN
    RETURN 'unchanged';
  END IF;

  INSERT INTO public.order_ai_objections (order_id, objected, policy_version, source, actor_id, recorded_at)
  VALUES (p_order_id, p_objected, p_policy_version, v_source, p_actor_id, clock_timestamp());

  UPDATE public.orders SET updated_at = now() WHERE id = p_order_id;
  RETURN 'recorded';
END;
$$;

REVOKE ALL ON FUNCTION public.record_ai_objection(uuid, uuid, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_ai_objection(uuid, uuid, boolean, text) TO service_role;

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
          WHERE d.order_id = o.id AND l.first_opened_at IS NOT NULL), '[]'::jsonb),
        'ai_objections', COALESCE((SELECT jsonb_agg(jsonb_build_object('objected', a.objected, 'recorded_at', to_char(a.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'policy_version', a.policy_version) ORDER BY a.recorded_at) FROM public.order_ai_objections a WHERE a.order_id = o.id), '[]'::jsonb)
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