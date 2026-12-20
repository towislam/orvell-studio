ALTER TABLE public.orders
  ADD COLUMN portfolio_permission_withdrawn_at timestamptz,
  ADD COLUMN portfolio_permission_withdrawn_by uuid;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_portfolio_withdrawal_recorded_together
    CHECK ((portfolio_permission_withdrawn_at IS NULL) = (portfolio_permission_withdrawn_by IS NULL)),
  ADD CONSTRAINT orders_portfolio_withdrawal_only_after_yes
    CHECK (portfolio_permission_withdrawn_at IS NULL OR portfolio_permission IS TRUE);

COMMENT ON COLUMN public.orders.portfolio_permission_withdrawn_at IS 'When an administrator recorded the customer''s withdrawal of a YES. Once set, the permission counts as NO; portfolio_permission keeps the original answer.';
COMMENT ON COLUMN public.orders.portfolio_permission_withdrawn_by IS 'The administrator account that recorded the withdrawal.';

CREATE FUNCTION public.guard_portfolio_permission() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.portfolio_permission IS NOT NULL
     AND (NEW.portfolio_permission IS DISTINCT FROM OLD.portfolio_permission
          OR NEW.portfolio_permission_at IS DISTINCT FROM OLD.portfolio_permission_at) THEN
    RAISE EXCEPTION 'The customer''s original portfolio permission answer cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.portfolio_permission_withdrawn_at IS NOT NULL THEN
    IF NEW.portfolio_permission_withdrawn_at IS DISTINCT FROM OLD.portfolio_permission_withdrawn_at
       OR NEW.portfolio_permission_withdrawn_by IS DISTINCT FROM OLD.portfolio_permission_withdrawn_by THEN
      RAISE EXCEPTION 'A recorded portfolio permission withdrawal cannot be changed' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.portfolio_permission_withdrawn_at IS NOT NULL THEN
    NEW.portfolio_permission_withdrawn_at := now();
    NEW.portfolio_permission_withdrawn_by := COALESCE(auth.uid(), NEW.portfolio_permission_withdrawn_by);
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.guard_portfolio_permission() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER orders_guard_portfolio_permission
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_portfolio_permission();