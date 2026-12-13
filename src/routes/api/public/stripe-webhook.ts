import { createFileRoute } from '@tanstack/react-router';
import { handleStripeWebhook, safeErrorText } from '@/lib/stripe-webhook';

// Called by Stripe, not by the website. The handler trusts nothing until the Stripe signature
// over the raw body is verified, and never returns customer or order details.
export const Route = createFileRoute('/api/public/stripe-webhook')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rawBody = await request.text();
        try {
          const { createWebhookDeps } = await import('@/lib/stripe-webhook.server');
          const result = await handleStripeWebhook(rawBody, request.headers.get('stripe-signature'), createWebhookDeps());
          // One line per delivery, successes included: Stripe references and outcome only.
          const line = JSON.stringify(result.log);
          if (result.status >= 500) console.error('[stripe-webhook]', line);
          else if (result.log.outcome === 'order_created' || result.log.outcome === 'duplicate') console.info('[stripe-webhook]', line);
          else console.warn('[stripe-webhook]', line);
          return Response.json(result.body, { status: result.status, headers: { 'Cache-Control': 'no-store' } });
        } catch (error) {
          // A 500 makes Stripe deliver the event again later.
          console.error('[stripe-webhook]', JSON.stringify({ status: 500, outcome: 'rejected', reason: 'processing_failed', error: safeErrorText(error) }));
          return Response.json({ received: false, outcome: 'rejected', reason: 'processing_failed' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
        }
      },
    },
  },
});
