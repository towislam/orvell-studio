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
- [ ] Stripe webhook: live endpoint registered and verified with harmless signed requests; a test-mode payment created one order (since deleted). Waiting on the first real live payment to confirm order creation, and on the owner confirming in Stripe that package prices include tax. Reliability work (safe logs, admin Payment Exceptions with reprocess, all-or-nothing order saving) is built and tested in preview on 13 December 2026 and waits on the owner's review and publish.
- [x] Refund & Cancellation Policy page added at /refund-policy with a footer link, using the owner's wording. Terms & Conditions page waits on the owner's text.
- [x] Privacy Policy page added at /privacy-policy (20 sections, owner wording) with a footer link and links from the Terms; waits on the owner's review and publish.
- [ ] Order emails: built and verified in preview on 13 December 2026 (sender domain active, both emails sent once to hello@orvellstudio.com from a temporary test order, since deleted; Send again and the admin notification switch checked). Waiting on the owner's review and publish, his decision on the visible sender address, and the first real paid order to confirm the automatic send.
