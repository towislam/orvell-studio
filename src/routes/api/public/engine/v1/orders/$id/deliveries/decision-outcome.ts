import { createFileRoute } from '@tanstack/react-router';

// Called by the production engine, not by the website. Nothing is read or written until the request
// signature is verified; see src/lib/engine-api.ts for the rules.
export const Route = createFileRoute('/api/public/engine/v1/orders/$id/deliveries/decision-outcome')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { respondToEngine } = await import('@/lib/engine-api.server');
        return respondToEngine(request);
      },
      // The wrong method is still answered by the engine rules, so the refusal is signed like every other answer.
      GET: async ({ request }) => {
        const { respondToEngine } = await import('@/lib/engine-api.server');
        return respondToEngine(request);
      },
    },
  },
});
