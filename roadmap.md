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
- [ ] Order emails: published to orvellstudio.com on 13 December 2026 and checked on the live dashboard with a temporary test order (deleted). Waiting only on the first real paid order to confirm the automatic send.
- [x] Owner QC: Ready for QC list, Approve / Reject / Withdraw on the order page, order status follows the decision; checked in preview with temporary records (deleted). Unpublished.
- [x] Connections list shows Active / Ready / Pending from real records. Unpublished.
- [ ] Photographer accounts: automatic account after first paid order and a private orders page are built; not yet seen with a real photographer sign-in. Unpublished; four new emails (ready for QC, delivery sent, account ready, alert) wait on the owner's wording review.
- [ ] Mac mini engine link: the website speaks the engine's contract (seven routes, X-Orvell signing, signed answers, replay protection, idempotency, orvell-approval/1 decisions) and reproduces every value in website_contract.json in its tests. ENGINE_API_SECRET is saved. On 20 December 2026 the database routines were run on a made-up order in a dry run that was undone (stage, repeat, conflict, approve, withdraw, dispatch, download, forward-only status), and signed requests to the preview were answered and signed correctly, including wrong methods and unknown addresses. Unpublished. Waits on: the owner copying the public approval key from admin Settings into the engine, confirming the engine accepts the unchanged status names and the package_in_use refusal, his approval to publish, and then a real end-to-end test. Open question: the customer's final email goes at dispatch, not after download.
- [ ] MASV: waits on the owner's MASV details (portal, API access, notification access from MASV support) and approval of the upload-invitation plan.
- [x] Email review (19 December 2026): customer upload instructions email added, every trigger checked, branded sign-in emails set up. Unpublished; wordings wait on the owner's review.
- [ ] Per-order upload invitations (approved 19 December 2026): built, saved and unpublished. Rules, database routines and the upload page's behaviour are tested with stand-ins; the upload page (unknown, closed, cancelled, expired and used links, the form) and the order page's Customer upload panel were checked in a browser with temporary records (deleted). Nothing has been run against the real MASV account, so progress, pause/resume and the MASV confirmation are unproven. The production portal address is saved in Settings and recognised by MASV. Waits on the owner adding the MASV key (MASV_API_KEY) and approving one small real test upload; no "production started" email exists because the Mac mini link is still missing.
