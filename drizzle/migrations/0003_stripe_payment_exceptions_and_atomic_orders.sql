CREATE TABLE public.stripe_payment_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stripe_session_id text NOT NULL UNIQUE,
  stripe_event_id text NOT NULL,
  event_type text NOT NULL,
  livemode boolean NOT NULL,
  amount_pence integer,
  currency text,
  package_name text,
  failure_reason text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  attempts integer NOT NULL DEFAULT 1,
  last_attempt_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stripe_payment_exceptions_order_id_idx ON public.stripe_payment_exceptions (order_id);
CREATE INDEX stripe_payment_exceptions_status_created_idx ON public.stripe_payment_exceptions (status, created_at DESC);

REVOKE ALL ON public.stripe_payment_exceptions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.stripe_payment_exceptions TO authenticated;
GRANT ALL ON public.stripe_payment_exceptions TO service_role;

ALTER TABLE public.stripe_payment_exceptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read payment exceptions" ON public.stripe_payment_exceptions
  FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

CREATE TRIGGER stripe_payment_exceptions_set_updated_at
  BEFORE UPDATE ON public.stripe_payment_exceptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Records a paid payment that could not become an order; one row per Stripe session, never duplicated.
CREATE FUNCTION public.record_stripe_payment_exception(
  p_session_id text, p_event_id text, p_event_type text, p_livemode boolean,
  p_amount_pence integer, p_currency text, p_package_name text, p_reason text
) RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = public
AS $$
  INSERT INTO public.stripe_payment_exceptions AS e
    (stripe_session_id, stripe_event_id, event_type, livemode, amount_pence, currency, package_name, failure_reason)
  VALUES (p_session_id, p_event_id, p_event_type, p_livemode, p_amount_pence, p_currency, p_package_name, p_reason)
  ON CONFLICT (stripe_session_id) DO UPDATE SET
    attempts = e.attempts + 1,
    last_attempt_at = now(),
    failure_reason = EXCLUDED.failure_reason,
    amount_pence = COALESCE(EXCLUDED.amount_pence, e.amount_pence),
    currency = COALESCE(EXCLUDED.currency, e.currency),
    package_name = COALESCE(EXCLUDED.package_name, e.package_name)
  WHERE e.status <> 'resolved';
$$;

-- Saves photographer, order and internal note together or not at all. Returns the new order id,
-- or NULL when an order for this Stripe payment already exists. Resolves a matching exception either way.
CREATE FUNCTION public.create_stripe_order(
  p_session_id text, p_payment_reference text,
  p_email text, p_name text, p_business_name text, p_phone text,
  p_package_name text, p_photograph_count integer, p_amount_pence integer, p_note text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_photographer uuid;
  v_order uuid;
BEGIN
  SELECT id INTO v_order FROM public.orders WHERE stripe_payment_reference = p_payment_reference;
  IF v_order IS NULL THEN
    INSERT INTO public.photographers (name, business_name, email, phone)
    VALUES (p_name, p_business_name, p_email, p_phone)
    ON CONFLICT (lower(email)) DO NOTHING
    RETURNING id INTO v_photographer;
    IF v_photographer IS NULL THEN
      SELECT id INTO STRICT v_photographer FROM public.photographers WHERE lower(email) = lower(p_email);
    END IF;

    INSERT INTO public.orders (photographer_id, package_name, photograph_count, amount_pence, currency, stripe_payment_reference, payment_status)
    VALUES (v_photographer, p_package_name, p_photograph_count, p_amount_pence, 'gbp', p_payment_reference, 'paid')
    ON CONFLICT (stripe_payment_reference) DO NOTHING
    RETURNING id INTO v_order;

    IF v_order IS NOT NULL THEN
      INSERT INTO public.order_internal_notes (order_id, note) VALUES (v_order, p_note);
      UPDATE public.stripe_payment_exceptions SET status = 'resolved', order_id = v_order, resolved_at = now()
        WHERE stripe_session_id = p_session_id AND status <> 'resolved';
      RETURN v_order;
    END IF;
    SELECT id INTO v_order FROM public.orders WHERE stripe_payment_reference = p_payment_reference;
  END IF;

  UPDATE public.stripe_payment_exceptions SET status = 'resolved', order_id = v_order, resolved_at = now()
    WHERE stripe_session_id = p_session_id AND status <> 'resolved';
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.record_stripe_payment_exception(text, text, text, boolean, integer, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_stripe_order(text, text, text, text, text, text, text, integer, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_stripe_payment_exception(text, text, text, boolean, integer, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_stripe_order(text, text, text, text, text, text, text, integer, integer, text) TO service_role;