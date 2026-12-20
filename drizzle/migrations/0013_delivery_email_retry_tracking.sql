-- The website retries the delivery email by itself. These fields record how often it tried and why the last
-- try failed, as a short code only: never the download address, a secret or any message text.
ALTER TABLE public.order_deliveries
  ADD COLUMN download_email_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN download_email_last_attempt_at timestamptz,
  ADD COLUMN download_email_last_error text CHECK (download_email_last_error IS NULL OR download_email_last_error ~ '^[a-z0-9_]{1,60}$'),
  ADD COLUMN download_email_failed_at timestamptz;