---
title: Payments Policy
slug: payments
summary: Accepted payment methods, how UPI, cards, netbanking and Cash on Delivery work, and payment security.
updatedAt: 2027-01-01
order: 5
category: Orders & Payments
aliases:
  - payment
  - pay
  - upi
  - cod
  - cash on delivery
  - razorpay
  - stripe
  - card
---

**Simulation scope:** ShopGrade is an educational commerce prototype. This document describes illustrative policy rules, not a real commercial offer or live operations commitment. Demo orders do not collect real money or send physical parcels. Grade can explain the policy but cannot approve or execute a refund, cancellation, return, exchange or real payment.

## Currency and taxes

All prices on ShopGrade are displayed in **Indian Rupees (INR)** and all charges are billed in INR. Listed prices exclude the separate estimated tax; the current demo storefront adds illustrative GST at **18%** of the discounted subtotal. This estimate is not a legal tax calculation. Tax is shown as a separate line in your bag and order summary before you pay.

## Accepted payment methods

| Method | How it works | Availability |
| --- | --- | --- |
| Card | Hosted card payment through Stripe. You enter card details on the payment provider's secure page. | When Stripe is configured on this deployment |
| UPI | UPI payment through a Razorpay payment link or checkout page. Pay using any UPI app or UPI ID. | When Razorpay is configured on this deployment |
| Cash on Delivery (COD) | Pay cash or by UPI to the delivery partner when the parcel arrives. | Enabled on eligible PIN codes and orders from ₹500 to ₹50,000 |

Netbanking and wallet options are shown only when the configured payment gateway supports them. The checkout page always shows the methods available for your cart and address; unavailable methods are not charged.

## Cash on Delivery rules

- COD is available for orders with a total value between **₹500 and ₹50,000** (inclusive) on eligible PIN codes.
- Please keep exact change ready where possible. The delivery partner may offer UPI collection in some areas.
- COD orders are confirmed without online payment. The payment remains pending until collected at delivery.
- If you refuse a COD parcel, no fee is charged. Repeated refusals or suspicious orders may result in COD being disabled for future orders.
- COD refunds for returned items are paid by UPI or bank transfer after inspection within 5–7 business days.

## Payment security

- ShopGrade never stores full card numbers, CVV or UPI PINs. Card payments are processed on Stripe's hosted checkout; UPI payments are handled by Razorpay.
- We do not ask for OTPs, UPI PINs, CVV or passwords by email, phone or chat. If anyone requests them claiming to be from ShopGrade, do not share them and report it to support@shopgrade.example.
- Payment webhooks are verified cryptographically before an order is marked paid. Orders remain **PAYMENT_PENDING** until the gateway confirms success.
- In the rare event a payment succeeds but the order is not confirmed, the amount is automatically reversed or refunded. Contact support with the gateway payment reference if it is not resolved within 7 business days.

## Payment failures and pending payments

If a payment fails, no order is confirmed and any inventory reserved for you is released automatically after **35 minutes**. You can retry checkout from your bag. Some banks may show a temporary hold that disappears within 5–7 business days.

If you close the payment page without paying, the order remains pending until the reservation expires and is then cancelled automatically. You can start a new checkout without waiting.

## Offers, discounts and pricing errors

Discounts and coupon codes are applied at checkout and shown before payment. Only one coupon code can be used per order unless stated otherwise. If an obvious pricing or catalog error occurs, we may cancel the affected order and refund the full amount paid, as described in the [Cancellation Policy](/policies/cancellation).

## Invoices and receipts

A payment receipt is emailed to the address provided at checkout after payment succeeds. For COD orders, the courier's receipt is proof of collection and a payment receipt is issued once the amount is confirmed. For invoice or GST documentation, contact support with your order number.

## Demo deployment note

ShopGrade's demo catalog prices, stock and orders are managed in the ShopGrade database. When live payment keys (Stripe or Razorpay) are not configured, the checkout exposes only the methods that are actually available and will clearly show an error if a selected method cannot be started. Demo orders placed through Grade collect no payment and are recorded with the status `demo_placed`; they are not payment receipts.

## Related policies

- [Refund Policy](/policies/refund)
- [Cancellation Policy](/policies/cancellation)
- [Shipping & Delivery Policy](/policies/shipping)
