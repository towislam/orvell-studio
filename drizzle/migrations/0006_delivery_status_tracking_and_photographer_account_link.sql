CREATE FUNCTION public.sync_order_status_from_delivery()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  v_target public.workflow_status;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status = OLD.status THEN RETURN NEW; END IF;
  v_target := CASE NEW.status
    WHEN 'staged' THEN 'quality_control'::public.workflow_status
    WHEN 'approved' THEN 'ready_for_delivery'::public.workflow_status
    WHEN 'rejected' THEN 'editing_in_progress'::public.workflow_status
    ELSE NULL END;
  IF v_target IS NOT NULL THEN
    UPDATE public.orders SET workflow_status = v_target
      WHERE id = NEW.order_id AND workflow_status < 'delivered' AND workflow_status <> v_target;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER sync_order_status_from_delivery AFTER INSERT OR UPDATE OF status ON public.order_deliveries
  FOR EACH ROW EXECUTE FUNCTION public.sync_order_status_from_delivery();

REVOKE ALL ON FUNCTION public.sync_order_status_from_delivery() FROM PUBLIC, anon, authenticated;

-- Connects a photographer record to the sign-in account that has the same email. Server-only.
CREATE FUNCTION public.link_photographer_account(p_photographer_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_user uuid;
BEGIN
  SELECT u.id INTO v_user
    FROM auth.users u JOIN public.photographers p ON lower(u.email) = lower(p.email)
    WHERE p.id = p_photographer_id AND p.user_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.photographers other WHERE other.user_id = u.id)
    LIMIT 1;
  IF v_user IS NULL THEN RETURN NULL; END IF;
  UPDATE public.photographers SET user_id = v_user WHERE id = p_photographer_id AND user_id IS NULL;
  RETURN v_user;
END;
$$;

REVOKE ALL ON FUNCTION public.link_photographer_account(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.link_photographer_account(uuid) TO service_role;