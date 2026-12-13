# ORVELL Studio
- [x] Build editorial design system and homepage.
- [x] Build Services, About, Portfolio and Contact pages.
- [x] Store and verify private contact enquiries.
- [x] Verify mobile navigation, images, gallery and page metadata.

- [x] Verify ORVELL name-only rebrand across all pages and mobile navigation.

- [x] Verify the four approved services across homepage, Services and enquiry choices.
- [x] Add approved pricing to Home and Services and verify all package enquiry actions on desktop and mobile.
- [x] Connect and verify all five supplied Stripe Payment Links without making payments; preserve custom quotations and pricing design.
- [x] Create and verify the approved order system tables and access rules (photographers, orders, order_internal_notes, user_roles); dashboard and admin account wait for a later request.
- [x] Private administrator account created: registration closed, private sign-in and password pages, admin role assigned server-side. Owner confirmed sign-in and administrator access on 13 December 2026.
- [x] Private admin dashboard built and verified as the administrator (overview, photographers, orders with search and filters, order details, notes, file links); test records removed. Not yet on the live site until published; a signed-in non-admin account was not tested in the browser.
- [x] Admin workspace expanded with Packages, Payments, Photo Projects, File Transfers, Messages, Analytics and Settings; unavailable features marked Pending; non-admin and cross-photographer isolation verified with a temporary account; no database changes. Not on the live site until published.
- [ ] Stripe webhook endpoint built (/api/public/stripe-webhook) and rule-tested, but NOT connected: waits on the owner to publish, register the endpoint in Stripe test mode and add STRIPE_WEBHOOK_SECRET_TEST; then a real test-mode payment must create an order before going live with STRIPE_WEBHOOK_SECRET and STRIPE_SECRET_KEY (restricted, Payment Links read). Keep admin "Pending" labels until that test passes.
