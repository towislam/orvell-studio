import { createWorkflow } from '@lovable.dev/workflows-sdk';
import { z } from 'zod';
import { recordDeliveryEmailGaveUp, sendDeliveryEmailAttempt } from '@/lib/delivery-email.server';

// One run per delivery, started when the production engine hands over the download link. The engine forgets
// the link once the website has acknowledged it, so the website alone retries the customer's email.
// maxAttempts below is DELIVERY_EMAIL_MAX_ATTEMPTS in src/lib/delivery-email.ts; keep the two the same.
export const deliveryEmail = createWorkflow({
  id: 'delivery-email',
  version: 'v1',
  description: 'Sends a customer their delivery email with the download button, and keeps trying if it fails.',
  input: z.object({ deliveryId: z.string().uuid() }),
}).handler(async (ctx) => {
  let gaveUp = false;
  try {
    await ctx.step('send-delivery-email', () => sendDeliveryEmailAttempt(ctx.input.deliveryId), {
      retry: { maxAttempts: 12, backoff: 'exponential', baseMs: 60000 },
      meta: {
        title: 'Send the delivery email',
        description: `Emails the customer their ORVELL delivery email with the download button, using the download link stored for this delivery.
- Sends nothing if the email was already sent, or if the photographs have already been downloaded.
- If sending fails, tries again up to 12 times in total, waiting longer after each failure, starting at one minute.
- A repeat of an email that did go out is recognised and is not delivered twice.
- Records each failed attempt on the delivery as a count and a short reason code, never the download link.
- After the third failure in a row, emails the owner once that the email keeps failing.
- If the customer's address no longer accepts our emails, stops and emails the owner instead.
- Once the email is sent, records the time and removes the stored download link.`,
      },
    });
  } catch {
    gaveUp = true;
  }
  if (gaveUp) {
    await ctx.step('record-give-up', () => recordDeliveryEmailGaveUp(ctx.input.deliveryId), {
      meta: {
        title: 'Report the unsent email',
        description: 'Marks the delivery as not emailed, so the order page shows it, and emails the owner once that the website has stopped trying and the customer needs to be contacted directly.',
        branches: [{ id: 'all-attempts-failed', description: 'Every attempt to send the email failed' }],
      },
    });
  }
});
