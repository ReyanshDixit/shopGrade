---
title: Privacy Policy
slug: privacy
summary: What personal data ShopGrade collects, why we use it, who we share it with, and your privacy rights.
updatedAt: 2027-01-01
order: 7
category: Account & Security
aliases:
  - privacy
  - personal data
  - data protection
  - cookies
  - gdpr
  - dpdp
---

## Scope of this policy

This Privacy Policy explains how ShopGrade handles personal data when you browse the storefront, create an account, use the shopping assistant, place an order or contact support. ShopGrade is the controller of the personal data described here.

## Personal data we collect

| Category | Examples | When collected |
| --- | --- | --- |
| Account data | Name, email address, password hash, email verification status, role | Registering or signing in |
| Order and delivery data | Delivery address, phone number, email, order items, totals, order notes, payment status | Checkout and order fulfilment |
| Payment data | Payment method type, gateway reference, amount, status, refund reference | Checkout and payment webhooks |
| Support and communication data | Emails or messages you send us, complaint details, return photos | When you contact us or raise a return |
| Shopping assistant data | Your messages, inferred shopping preferences (such as size or budget) and any optional feedback | When you use the assistant |
| Technical and security data | IP address, request ID, device/browser metadata, security audit logs, rate-limit counters | Automatically when you use the site |

We do **not** collect or store full card numbers, CVV, UPI PINs or banking passwords. Card details are entered on Stripe's hosted page, and UPI payments are handled by Razorpay when configured.

## How we use personal data

- **To create and secure your account**, verify email addresses, reset passwords and prevent unauthorised access.
- **To process orders**, calculate totals, collect payments, deliver parcels, handle cancellations, returns and refunds, and send transactional updates.
- **To provide the shopping assistant**, find relevant catalog items, answer policy questions and, if you are signed in, show your order status. Order-history lookup happens on our server using your session; we do not send your name, email, address or order history to an external AI provider.
- **To prevent fraud and abuse**, enforce rate limits, investigate payment disputes and protect the store, our customers and the public.
- **To comply with law**, keep tax, accounting and audit records and respond to lawful requests.
- **To improve the store**, understand aggregate usage and errors through logs and metrics without building advertising profiles.

We do not sell personal data, and we do not use your data for third-party targeted advertising.

## Legal bases

Where applicable law such as India's Digital Personal Data Protection Act, 2023 or the EU/UK GDPR applies, we rely on: performance of a contract (orders), your consent (optional features and non-essential cookies, where required), our legitimate interests (security, fraud prevention, service improvement) and legal obligations (tax and accounting).

## Who we share data with

We share the minimum data needed with:

- **Payment processors** — Stripe and Razorpay (when configured) to process payments, refunds and fraud checks.
- **Email delivery providers** — Resend (when configured) to send verification, password-reset and order emails.
- **Hosting, storage and infrastructure providers** — our cloud/database, object storage (S3-compatible storage or Supabase when configured) and error-monitoring providers.
- **Courier partners** — name, address and phone number to deliver your order.
- **Professional advisers and authorities** — when required by law or to establish or defend legal claims.

Processors act on our instructions under appropriate safeguards. We do not share your personal data with advertisers or data brokers.

## Artificial intelligence and the shopping assistant

Grade, the ShopGrade Concierge, answers using tools over ShopGrade's catalog, shipping rules, policy documents and, when you are signed in, your own orders. Product search, shipping and policy questions work without a chat model. If the operator enables a chat planning provider, Grade sends only canonical public catalog filters such as category, product type, colour, size and budget; raw conversation messages, prior turns and private order results are not sent to that planner. Catalog semantic search may send a search query to the configured Ollama embedding endpoint. The Grade policy reply path is deterministic and does not call a reply-rewriting provider. Orders are looked up server-side for the signed-in account only. The bounded server-side chat cache expires after 30 minutes; see the Cookie Policy for browser storage. Demo checkout does not collect real money or ship a parcel.

Do not type payment credentials, OTPs, passwords or other sensitive personal data into the assistant.

## Cookies and local storage

We use a small number of essential cookies for sign-in sessions and your bag, and a local-storage flag for your cookie preference. We do not currently run third-party advertising or analytics trackers. For the full list, see the [Cookie Policy](/policies/cookies).

## Data retention

- Account data: while your account is active.
- Order and tax records: retained for accounting and legal purposes (up to 8 years where required), and anonymised from your active profile if you delete your account.
- Security and server logs: typically 30–90 days, unless needed longer for an investigation.
- Abandoned guest carts: purged after the cart cookie expires or after inactivity.
- Reset and verification tokens: until used, expired, or replaced.

## Your rights

Subject to applicable law, you may request access, correction, deletion, withdrawal of consent, restriction of processing, portability, or raise a grievance about your personal data. You can update addresses and delete your account directly in **Your account**. For other requests, email support@shopgrade.example from your registered email address. We respond within 30 days unless the law requires a different period. You may also complain to your local data protection authority.

## Security

We use HTTPS in production, httpOnly and same-site cookies, Argon2id password hashing, hashed single-use tokens, request validation, CSRF origin checks, rate limiting and audit logs. No method is completely secure; if we become aware of a breach affecting your data we will notify you and the regulator as required.

## Children's privacy

ShopGrade is not intended for children under 18. We do not knowingly collect personal data from children. If you believe a child has created an account, contact us so we can delete it.

## Changes and contact

We may update this policy; the effective date at the top of this page shows the current version. For privacy questions or grievances, contact support@shopgrade.example. If you are in the EU/EEA, you may also contact your supervisory authority.
