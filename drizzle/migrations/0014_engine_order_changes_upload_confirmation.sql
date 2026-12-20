CREATE OR REPLACE FUNCTION public.engine_order_changes(p_after_changed_at timestamptz, p_after_order_id uuid, p_limit integer)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$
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
      ) || CASE WHEN o.payment_status = 'paid' THEN jsonb_build_object('email', p.email) ELSE '{}'::jsonb END AS item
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
$$;