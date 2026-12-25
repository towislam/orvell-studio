<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project structure
- Keep shared studio navigation and footer around the root Outlet; every public page has a separate leaf route and page-specific metadata for reliable navigation and sharing.
- Keep replaceable photography pointers and editorial copy in src/lib/studio-content.ts; store media through Lovable Assets so authorised photography can replace the illustrative collection centrally.
- Contact enquiries use a validated public server function with server-only insert access; no visitor can read or change submissions, and the owner is emailed after the enquiry is saved.
- Search: pageHead(title, description, path, image) sets the canonical address for every indexed page; facts for search engines live in src/lib/seo.ts and must match the page; a new public page goes into indexedPaths and public/sitemap.xml (seo.test.ts checks both). /free-trial stays noindex.
- Admin inbox folders follow src/lib/inbox.ts; enquiries are archived, never deleted, there.
- Keep studio visual roles in src/styles.css and interactive controls in the shared Button component so the editorial design stays consistent.

- Brand-name replacements touch only copy, metadata, the wordmark and favicon; never styles, photography or enquiry logic.

- Keep service names and descriptions in src/lib/service-catalog.ts, shared by page displays and enquiry options/validation, so every entry point offers the same services without loading media into validation.
- Keep package data, integer-pence pricing and user-supplied Stripe Payment Links in src/lib/pricing-catalog.ts to keep all pricing displays consistent; package actions use external checkout links while custom quotations remain contact enquiries.

- Order system data lives in photographers, orders and order_internal_notes with admin access decided by has_role() on user_roles; keep anything customers must not see (internal notes) in its own admin-only table because RLS cannot hide columns, and store file links only, never files.

- Accounts are created server-side only: public sign-up stays off, /auth offers sign-in and password reset but never registration, protected pages live under src/routes/_authenticated/, and roles are granted only by server-side data changes to user_roles, so no visitor can self-register or self-promote.
- Emailed account links are built with emailLinkOrigin() in src/lib/site-url.ts, never raw window.location.origin: Lovable preview addresses require a Lovable login, so links requested there must open on the public site.

- The admin dashboard lives under src/routes/_authenticated/admin/ behind a has_role() check and reads and writes the existing tables with the signed-in browser client, so RLS stays the enforcement; shared reads are in src/lib/admin-queries.ts and status, revenue and link rules in src/lib/order-workflow.ts so every screen counts the same way.
- Website enquiries reach admins only through src/lib/admin-messages.functions.ts, which checks has_role() as the caller first, so contact_submissions and enquiry_replies keep no browser access; replies follow src/lib/enquiry-reply.ts (saved first, then emailed under the reply id, never to an address the browser sends); admin sections list anything unbuilt as Pending.

- Stripe payments reach the app only through src/routes/api/public/stripe-webhook.ts; rules in src/lib/stripe-webhook.ts (pure, tested), database/Stripe access in stripe-webhook.server.ts. The signed event only names a Checkout Session; every order decision comes from records fetched from Stripe server-side and from the pricing catalogue, and the unique orders.stripe_payment_reference is the duplicate guard, so nothing a browser sends can create or price an order.
- A session Stripe says is paid is never dropped silently: refusals go to stripe_payment_exceptions (no customer details). Orders are saved only through create_stripe_order (one transaction, service-role only); temporary failures answer 500, permanent ones 200, and admin reprocessing runs the same processCheckoutSession rules.
- Webhook logs: one JSON line per delivery (Stripe references, type, outcome, reason); never bodies, signatures, keys or customer details.

- Keep owner-approved policy text (refunds, future terms) word for word in its own file under src/lib/, rendered by a leaf route and linked from the shared footer, so legal wording is never paraphrased by page code.

- App emails are React Email templates in src/lib/email-templates/ (shared styles in shared.tsx, registered in registry.ts) and are sent only from server code through sendTemplateEmail with an idempotency key derived from the order id and template name; never add a generic send endpoint, queue, email table or unsubscribe page, and keep /lovable/* out of all middleware, because Lovable handles delivery, suppression and unsubscribes.
- Order emails are triggered only through the onOrderCreated hook of processCheckoutSession (webhook and exception reprocessing alike) and the admin-only resend function; rules live in src/lib/order-emails.ts (pure, tested) and database/email access in order-emails.server.ts. Sent state is the *_email_sent_at fields on orders plus the per-order idempotency key, an email failure never throws into order creation, and the admin notification switch lives in admin_settings and must never gate the customer confirmation.

- Photographer accounts are created only by ensurePhotographerAccount after a paid order; /account reads own rows through RLS.
- Delivery decisions go only through decideOrderDelivery (admin checked, signed server-side; rules in src/lib/delivery-decision.ts); order status follows delivery status by database trigger.
- The owner's own notifications go to one private Telegram chat (words in telegram.ts, sending in telegram.server.ts, plain text only, never throws). Alerts are emailed too; routine news is emailed only when Telegram did not take it. Only the new-order message carries customer details.
- Automated-step emails go through notifications.server.ts and never throw; Connections come from recorded facts in connection-status.ts, never from configuration alone.

- Upload invitations: rules in src/lib/upload-invitations.ts (pure, tested), database/email access in upload-invitations.server.ts, every MASV call in masv.server.ts only. The personal link is stored as a hash; an order is marked received only through record_upload_confirmation after MASV's own package list reports "finalized", never on the browser's word.

- The engine reports awaiting_editing and editing_in_progress through orders/$id/progress (forward only); quality control and later follow the delivery trigger, never a progress report.

- The engine API (src/routes/api/public/engine/v1, via respondToEngine) follows src/test/fixtures/website_contract.json, reproduced byte for byte by engine-contract.test.ts; rules in engine-api.ts, signing in engine-auth.ts and delivery-approval.ts.

- The engine's download link is secret: sealed by download-link.ts, opened only in delivery-email.server.ts, erased after use; never in answers, logs or admin. The website alone retries that email (one startRun per delivery).

- The free trial thank-you discount lives in src/lib/trial-offer.ts: booked once, a day after the trial's delivery email, never marked essential (so it can be unsubscribed from). The webhook accepts only that coupon for exactly its percentage; the coupon itself is made by the owner in Stripe.
