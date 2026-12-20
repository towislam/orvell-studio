ALTER TABLE public.orders
  ADD COLUMN portfolio_permission boolean,
  ADD COLUMN portfolio_permission_at timestamptz;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_portfolio_permission_recorded_together
  CHECK ((portfolio_permission IS NULL) = (portfolio_permission_at IS NULL));

COMMENT ON COLUMN public.orders.portfolio_permission IS 'The customer''s own YES (true) or NO (false) to portfolio and marketing use, given on the upload page. NULL means not answered and must never be read as YES.';
COMMENT ON COLUMN public.orders.portfolio_permission_at IS 'When the customer gave their portfolio and marketing answer.';