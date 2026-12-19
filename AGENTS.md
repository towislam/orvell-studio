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
- Contact enquiries use a validated public server function with server-only insert access; no visitor can read or change submissions, and no email delivery is promised until configured.
- Keep studio visual roles in src/styles.css and interactive controls in the shared Button component so the editorial design stays consistent.

- Keep brand-name replacements limited to copy, metadata, the shared wordmark and its favicon; preserve studio styles, photography and enquiry logic to avoid unintended redesigns.

- Keep service names and descriptions in src/lib/service-catalog.ts, shared by page displays and enquiry options/validation, so every entry point offers the same services without loading media into validation.
- Keep package data, integer-pence pricing and user-supplied Stripe Payment Links in src/lib/pricing-catalog.ts to keep all pricing displays consistent; package actions use external checkout links while custom quotations remain contact enquiries.

- Order system data lives in photographers, orders and order_internal_notes with admin access decided by has_role() on user_roles; keep anything customers must not see (internal notes) in its own admin-only table because RLS cannot hide columns, and store file links only, never files.

- Accounts are created server-side only: public sign-up stays off, /auth offers sign-in and password reset but never registration, protected pages live under src/routes/_authenticated/, and roles are granted only by server-side data changes to user_roles, so no visitor can self-register or self-promote.
- Emailed account links are built with emailLinkOrigin() in src/lib/site-url.ts, never raw window.location.origin: Lovable preview addresses require a Lovable login, so links requested there must open on the public site.

- The admin dashboard lives under src/routes/_authenticated/admin/ behind a has_role() check and reads and writes the existing tables with the signed-in browser client, so RLS stays the enforcement; shared reads are in src/lib/admin-queries.ts and status, revenue and link rules in src/lib/order-workflow.ts so every screen counts the same way.
- Website enquiries are shown to admins only through the server function in src/lib/admin-messages.functions.ts, which checks has_role() as the caller before any privileged read, so contact_submissions keeps no browser access; admin sections show only recorded data and list anything unbuilt as Pending instead of placeholders.

- Stripe payments reach the app only through src/routes/api/public/stripe-webhook.ts; the rules live in src/lib/stripe-webhook.ts (pure, tested with injected dependencies) and database/Stripe access in stripe-webhook.server.ts. The signed event only names a Checkout Session; every order decision (paid, currency, link, amount, customer) is made from the session and payment-link records fetched from Stripe with the server-side key of that mode, and package, count and amount come from the pricing catalogue, and the unique orders.stripe_payment_reference is the duplicate guard, so nothing a browser sends can create or price an order.
- Once Stripe's own copy of a session says paid, the webhook never drops it silently: a refusal is written to stripe_payment_exceptions (references and amounts only, no customer details) and shown on the admin-only Payment Exceptions page. Orders are saved only through the create_stripe_order database routine (photographer, order and note in one transaction, service-role only), temporary failures answer 500 so Stripe retries while permanent ones answer 200, and admin reprocessing runs the same processCheckoutSession rules so it cannot bypass validation or the duplicate guard.
- Webhook logs are one JSON line per delivery with Stripe event and session references, type, outcome and reason; never log request bodies, signatures, keys or customer details.

- Keep owner-approved policy text (refunds, future terms) word for word in its own file under src/lib/, rendered by a leaf route and linked from the shared footer, so legal wording is never paraphrased by page code.

- App emails are React Email templates in src/lib/email-templates/ (shared styles in shared.tsx, registered in registry.ts) and are sent only from server code through sendTemplateEmail with an idempotency key derived from the order id and template name; never add a generic send endpoint, queue, email table or unsubscribe page, and keep /lovable/* out of all middleware, because Lovable handles delivery, suppression and unsubscribes.
- Order emails are triggered only through the onOrderCreated hook of processCheckoutSession (webhook and exception reprocessing alike) and the admin-only resend function; rules live in src/lib/order-emails.ts (pure, tested) and database/email access in order-emails.server.ts. Sent state is the *_email_sent_at fields on orders plus the per-order idempotency key, an email failure never throws into order creation, and the admin notification switch lives in admin_settings and must never gate the customer confirmation.

- Photographer accounts are created only by server code after a paid order (ensurePhotographerAccount); /account reads only own rows through RLS, so public sign-up stays off.
- Delivery decisions go only through decideOrderDelivery (admin checked, signed server-side; rules in src/lib/delivery-decision.ts); order status follows delivery status by database trigger.
- Automated-step emails go through src/lib/notifications.server.ts and never throw; Connections are computed in src/lib/connection-status.ts from recorded facts, never Active from configuration alone.

- Upload invitations: rules in src/lib/upload-invitations.ts (pure, tested), database/email access in upload-invitations.server.ts, and every MASV call in masv.server.ts only. The personal link is stored as a hash and exists only in the customer's email; an order is marked received only through record_upload_confirmation after MASV's own package list reports "finalized", never on the browser's word, so no interrupted upload can mark an order received.

- The production engine API (seven routes under src/routes/api/public/engine/v1, all answered by respondToEngine) follows the engine's own contract: src/test/fixtures/website_contract.json is authoritative and src/test/engine-contract.test.ts must reproduce it byte for byte, so formats are never changed to suit the website. Rules live in engine-api.ts (pure), request/response signing in engine-auth.ts and the owner's signed decisions in delivery-approval.ts; responses to the engine carry only the contract's fields.
