---
title: Cookie Policy
slug: cookies
summary: The cookies and browser storage ShopGrade uses, why they are needed and how you can control them.
updatedAt: 2027-01-01
order: 10
category: Account & Security
aliases:
  - cookies
  - tracking
  - cookie consent
  - local storage
---

## What cookies are

Cookies are small text files stored by your browser. They help a website remember you between pages, keep your bag intact and secure your sign-in session. ShopGrade uses a deliberately small set of cookies and browser storage.

## Essential cookies we use

| Name | Purpose | Type | Duration |
| --- | --- | --- | --- |
| `sg_access` | Short-lived signed-in session token so account pages and checkout know who you are | First-party, HttpOnly, SameSite=Lax | Up to 15 minutes (refreshed automatically) |
| `sg_refresh` | Rotating refresh token that keeps you signed in securely | First-party, HttpOnly, SameSite=Lax, scoped to `/api/auth` | Up to 30 days or until you sign out |
| `sg_vid` | Binds an anonymous assistant conversation to the same browser | First-party, HttpOnly, SameSite=Lax | Up to 30 days |
| `sg_cart` | Anonymous bag identifier for guest shopping | First-party, HttpOnly, SameSite=Lax | Up to 30 days |
| `authjs.session-token` | Signed-in session created by Google sign-in (Auth.js) | First-party, HttpOnly, SameSite=Lax | Up to 30 days or until you sign out |
| `authjs.csrf-token` | Protects Auth.js sign-in and sign-out requests from cross-site request forgery | First-party, HttpOnly, SameSite=Lax | A few hours |
| `authjs.callback-url` | Remembers where to return you after Google sign-in | First-party, HttpOnly, SameSite=Lax | A few hours |

These cookies are strictly necessary to provide the cart, sign-in and checkout you ask for. In production they are marked `Secure` and are only sent over HTTPS.

## Browser storage

We store a single preference key in your browser's local storage:

| Key | Purpose | Duration |
| --- | --- | --- |
| `shopgrade_cookie_consent_v1` | Remembers that you dismissed the cookie notice so we do not show it on every page | Until you clear site data |

Grade keeps visible messages in memory only, clears them on account changes, and does not persist customer chat text in browser storage. A cross-tab reset signal contains no messages or account data. Grade also keeps a bounded server-side history of up to 12 messages in a cache with a 30-minute expiry, bound to the signed conversation owner. A signed-in conversation uses an account-bound token and cannot be resumed as a guest after sign-out; guest-to-account sign-in starts a new account conversation. Optionally, our rate limiter uses your IP address in server-side memory or Redis for a short window to prevent abuse; this is not a browser cookie.

## Cookies we do not use

- No third-party advertising or retargeting cookies.
- No social media pixels or cross-site tracking cookies.
- No third-party analytics trackers are configured in this deployment. If analytics are added later, we will update this policy and, where required, ask for consent before setting non-essential cookies.

## Managing cookies

You can delete or block cookies in your browser settings. Blocking essential cookies may prevent sign-in, bag persistence or checkout from working. Clearing the `sg_cart` cookie starts a new guest bag; clearing the consent key makes the cookie notice appear again.

For your choices about personal data, see the [Privacy Policy](/policies/privacy). Questions about cookies can be sent to support@shopgrade.example.

## Changes to this policy

We may update this Cookie Policy when we add or remove a cookie or storage key. The effective date at the top of this page shows the latest version.
