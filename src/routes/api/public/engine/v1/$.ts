import { createFileRoute } from '@tanstack/react-router';

// Any other address under the engine API. The engine rules refuse it, so an unknown path gets a signed
// "not found" (or "unauthorized") rather than an ordinary web page; see src/lib/engine-api.ts.
export const Route = createFileRoute('/api/public/engine/v1/$')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { respondToEngine } = await import('@/lib/engine-api.server');
        return respondToEngine(request);
      },
      POST: async ({ request }) => {
        const { respondToEngine } = await import('@/lib/engine-api.server');
        return respondToEngine(request);
      },
    },
  },
});
