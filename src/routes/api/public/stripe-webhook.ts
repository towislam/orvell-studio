import { createFileRoute } from '@tanstack/react-router';
import { handleStripeWebhook } from '@/lib/stripe-webhook';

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
          if (result.body.outcome !== 'order_created' && result.body.outcome !== 'duplicate') console.warn('[stripe-webhook]', result.status, result.body.reason);
          return Response.json(result.body, { status: result.status, headers: { 'Cache-Control': 'no-store' } });
        } catch (error) {
          // A 500 makes Stripe deliver the event again later.
          console.error('[stripe-webhook] processing failed', error instanceof Error ? error.message : 'unknown error');
          return Response.json({ received: false, outcome: 'rejected', reason: 'processing_failed' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
        }
      },
    },
  },
});
