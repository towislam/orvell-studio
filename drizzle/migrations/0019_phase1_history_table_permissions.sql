REVOKE ALL ON public.order_retention_events, public.order_acceptance_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.order_retention_events, public.order_acceptance_events TO authenticated;
GRANT ALL ON public.order_retention_events, public.order_acceptance_events TO service_role;