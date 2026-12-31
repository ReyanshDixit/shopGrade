---
docId: SG-DRAFT-SUPPORT-ADMIN-FRAUD-INCIDENT
approvalStatus: draft
audience: internal
owner: pending-owner-assignment
version: draft-0.1
effectiveDate: pending-approval
sourceEvidence: docs/policy-audit/COVERAGE-MATRIX.md
---

# Draft 07 — Support, chat privacy, fraud/abuse, admin actions and incident handling

> **PROPOSED — NOT ACTIVE.** Draft only; not loaded by the policy index, not served at `/policies`, not a current promise until owner-approved and merged into `content/policies/`.

**Related:** OD-9, OD-10, OD-11, OD-14, OD-15; `COVERAGE-MATRIX.md` A5–A8, T3–T4; `THREAT-MODEL.md` T2–T8, T12–T13.

## Current state (code evidence)

- **Support channel:** policy text uses `support@shopgrade.example` (placeholder domain). No ticketing, inbox, SLA or handoff system exists in the repo. Grade's new escalation reply points users to `support@shopgrade.example` with their order number and does not claim a ticket was created.
- **Chat data:** `/api/agent` route (`src/app/api/agent/route.ts`) sets the `sg_vid` visitor cookie and uses signed conversation tokens (12h TTL). Conversation history is stored server-side for 30 minutes (`CONVERSATION_HISTORY_TTL_SECONDS = 30 * 60`, cache key `agent:conv:v1:<key>`, `src/lib/ai/grade/session.ts:10,199,228`). The browser keeps the current thread in `sessionStorage` key `shopgrade_grade_thread_v1` (`src/components/store/assistant-chat.tsx:41`). `cookies.md` currently says "no chat transcript is stored on our servers" and lists only cookie-consent local storage; it omits `sg_vid` and session storage, so it contradicts the code.
- **Admin/RBAC:** admin routes use RBAC middleware/tests (`tests/rbac-admin.test.ts`); admin order status schema allows `PROCESSING/SHIPPED/DELIVERED`; admin product management, image presign and category/brand management exist (per docs/API). No admin audit-log model beyond `OrderEvent`/`WebhookEvent` and idempotency records was found in the schema.
- **Fraud/abuse:** policy mentions account suspension for fraud, abuse of offers, repeated refused COD parcels, return-policy abuse or security threats, with email notice and appeal. No automated detection/suspension workflow exists; admin can presumably act manually via existing admin tooling (not verified in detail).
- **Security promises:** no storage of full card numbers/CVV/UPI PINs (no such fields in `Payment`); webhook signature verification; idempotency; CSRF; rate limits; private order data kept out of model-provider requests; Grade never asks for passwords/OTPs/CVV/UPI PIN/card numbers (enforced by prompt + scope gate + tests).
- **No incident-response runbook section in public policies**; `docs/RUNBOOK.md` exists internally (not altered).

## Proposed changes

### A. Cookies & assistant privacy (`cookies.md`) — CONTRADICTION FIX (OD-10)

Replace the "no chat transcript stored" statement with text equivalent to:

> **Essential cookies and similar storage we use**
> - `sg_vid` (essential, first-party, HTTP-only where configured): a random visitor identifier used to bind a guest session and rate-limit/secure the assistant; it contains no personal details.
> - Account session cookies: set by our authentication layer when you sign in; required to keep you signed in and protect your account.
> - Cart cookie: identifies your guest cart so items stay in your bag.
> - Browser storage: `shopgrade_cookie_consent_v1` in local storage remembers that you dismissed the cookie notice; the assistant page may keep the current conversation thread in your browser's session storage for the tab session.
>
> **Assistant conversation history.** To keep context during a conversation, our server keeps the recent messages of an active assistant conversation in a cache for a limited time (currently 30 minutes) under a random conversation key. The history is used only to answer your follow-up messages and is not used for advertising. Starting a new conversation or letting the conversation expire removes it from the active cache; backup/log copies are governed by our Privacy Policy. The assistant does not store passwords, OTPs, UPI PINs, CVVs or card numbers — please do not send them.
>
> We do not use third-party advertising or cross-site tracking cookies. Any analytics, if enabled on a deployment, must be disclosed here with its purpose and provider before launch; otherwise state none are configured.

Adjust to the exact deployed cookie names/flags before publishing; verify whether cookies are HTTP-only/SameSite from route code rather than assuming. Remove or keep "No third-party analytics trackers are configured in this deployment" only after the owner confirms production config (A7 unverifiable in repo).

### B. Support & escalation (OD-11)

1. Replace `support@shopgrade.example` with the real monitored channel only when provisioned; until then policy should say "contact support through the channel shown on the Contact/Help page" or the placeholder must be clearly marked in internal drafts, not promised as monitored.
2. Add: "If you contact support about a refund, return, cancellation or complaint, include your order number and never send passwords, OTPs, UPI PINs, CVVs or full card numbers."
3. State that the chat assistant cannot create support tickets, execute refunds/cancellations/returns/exchanges or change account/order data; it can explain approved policies, help find products, check the signed-in customer's own order status/history and estimate shipping. Under existing six tools it cannot cancel orders through chat (including unpaid ones — such actions require the website/API workflow).
4. If a ticket/SLA promise is desired ("we reply within 24–48 business hours"), it must match a staffed support process; record the approved SLA in OWNER-DECISIONS.md.

### C. Fraud, abuse and account suspension

1. Keep categories of prohibited abuse (fraudulent payments, offer abuse, repeated COD refusals, return-policy abuse, security threats), but state that enforcement is a manual review by ShopGrade and that, where lawful, customers are notified and can appeal via support.
2. Do not claim automated detection.
3. Do not promise specific consequences (permanent ban, fee) that admin workflows cannot impose; make consequences proportionate: "may include cancelling orders, limiting COD, suspending or closing accounts."

### D. Admin actions, privileges and audit

1. Add an internal (not customer-facing) control statement for the team: admin/RBAC actions must be least-privilege, authenticated, logged with actor/time/reason, and never available through the Grade assistant or model providers; order/payment/customer data must not be pasted into external LLM prompts.
2. Public-facing text may say: "Only authorised ShopGrade personnel with role-based access can review or change order and account records; administrative actions are logged."
3. Engineering backlog: add a durable admin audit log if not present (schema currently shows `OrderEvent`/`WebhookEvent` only; confirm whether other logs exist).

### E. Incident handling (owner/ops)

1. Public policy addition candidate (after process exists): how to report a security or privacy incident (security contact), and what we do (contain, investigate, notify affected users/regulator where required).
2. Internal draft incident checklist (for the owner to adopt; not published in `content/policies/`):
   - confirm scope and affected data; preserve logs; rotate affected secrets/keys; disable compromised sessions; notify owner/legal; customer notification if required; post-incident review; update test/audit docs.
3. No secret values, credentials or personal data should be included in incident notes stored in this repo.

## Backend gaps / follow-ups

- Align cookie names/TTLs and storage disclosure with actual deployment config; update cookies policy after owner approval.
- Real support channel/ticketing/SLA (OD-11).
- Optional admin audit log model + writes; review admin routes for least privilege (not changed in this PR).
- Security-incident contact and notification procedure (OD-9/OD-15).

## Approval checklist

- [ ] Owner approves corrected cookies/assistant disclosure (OD-10) and contacts ops for exact cookie names/retention.
- [ ] Legal reviews privacy/incident statements (OD-9, OD-15).
- [ ] Merge approved text into `content/policies/cookies.md`, `privacy.md`, `account.md`, `terms.md` with approved metadata; re-run all gates.
