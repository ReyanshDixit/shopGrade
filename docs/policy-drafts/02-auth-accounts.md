---
docId: SG-DRAFT-AUTH-ACCOUNTS
approvalStatus: draft
audience: internal
owner: pending-owner-assignment
version: draft-0.1
effectiveDate: pending-approval
sourceEvidence: docs/policy-audit/COVERAGE-MATRIX.md
---

# Draft 02 — Accounts, authentication, guest checkout and deletion

> **PROPOSED — NOT ACTIVE.** Draft only; not loaded by the policy index, not served at `/policies`, not a current promise until owner-approved and merged into `content/policies/`.

**Related:** OD-9, OD-13; `COVERAGE-MATRIX.md` A1–A4.

## Current state (verified against repo docs/tests; owner should confirm at release)

- **Implemented and tested** (`docs/ARCHITECTURE.md`, `docs/API.md`, `tests/auth.test.ts`, `tests/auth-lifecycle.test.ts`):
  - Email/password registration with password rules (≥10 chars, upper/lower/number) and Argon2id hashing; no plaintext password storage or email.
  - Email verification link expiring after 24 hours; resend option.
  - Password reset flow with expiring reset tokens (per docs), session invalidation/refresh rotation; JWT access token ~15 min plus rotating opaque refresh token (per docs).
  - Google sign-in via Auth.js with server-side ID-token verification and verified-email handling.
  - Account deletion from account security settings after password re-confirmation (or typing DELETE for Google-only accounts), immediate and irreversible for profile/addresses etc., with active unpaid orders cancelled as noted in `order-service.ts` comments.
  - Session/device management and logout/revocation paths per docs/API.
- **Not evidenced in code:**
  - Guest-to-account order linking after sign-up. Guest checkout exists (`checkout-service.ts` guest path), but no explicit linking workflow was found. `account.md` currently implies customers can view orders placed as a guest after creating an account.
  - Exact retention of order/payment/tax records after account deletion (privacy draft / OD-9).
  - Account suspension criteria (fraud, repeated COD refusals, return abuse) exist in policy text but no automated suspension logic beyond documented admin/RBAC actions; owner must decide whether this remains a manual admin process.

## Proposed changes

1. **Guest orders wording.** Replace any promise that guest orders automatically appear in a new account with:

   > Orders placed as a guest are confirmed using the email address entered at checkout. Creating an account with the same verified email may let you see those orders only where a matching-order linking step has been completed successfully. If a guest order is missing from your account, contact support with the order number and checkout email.

2. **Account deletion wording.** State precisely what is deleted immediately (profile, saved addresses, sessions, password credential/Google link) and what is retained because of legal/accounting obligations (order, payment and tax records for the statutory period) without giving a number until OD-9 is decided. Example:

   > Deleting your account removes your profile, saved addresses, sign-in methods and active sessions immediately. Order, payment and tax records are retained only for as long as law requires and are not used for marketing. Some records may remain in encrypted backups until the backup rotation completes.

3. **Email verification timing.** Keep "24 hours" only when confirmed by the implementation (it is per docs/tests); if configurable, the policy should say "the expiry shown in the email (currently 24 hours)" so text never drifts from config.

4. **Suspension/appeals.** If suspension remains manual, add: "We may suspend accounts for fraud, abuse or security risk; where lawful and appropriate we notify you by email and provide an appeal route." Remove claims of automated detection that do not exist.

5. **Assistant privacy disclosure.** Add to account/assistant help text (and cookies policy): Grade keeps a short server-side conversation history (currently 30 minutes, Redis-compatible cache) to maintain context for the same browser session, and the browser may keep the current thread in session storage. Do not claim "no chat transcript is stored" (see Draft 07).

6. **Do not add new auth features in policy text before code + tests exist.** Guest linking, passkeys, social logins beyond Google or magic links must not appear in `content/policies/` until implemented and tested.

## Backend gaps to close (engineering backlog, not part of this audit's implementation)

- Decide and implement guest-order linking (verified email + explicit claim step, audit-logged, no cross-account leakage).
- Confirm account-deletion handling of unpaid orders, carts, addresses, sessions and backups; add regression tests for each exclusion claim.
- Consider explicit audit events for deletion/suspension (schema currently has order/payment/webhook idempotency models; no dedicated account audit model in repo docs).

## Approval checklist

- [ ] Owner/ops verifies each "implemented" bullet against the deployed build (especially reset/refresh token TTLs and deletion exclusions).
- [ ] Owner decides OD-13 wording for guest linking and retention.
- [ ] If approved, merge changes into `content/policies/account.md` with approved metadata, then run `pnpm test` + `pnpm agent:eval`.
