---
title: Frequently Asked Questions
slug: faq
summary: Quick answers about ordering, delivery, payments, returns, accounts, the shopping assistant and demo catalog.
updatedAt: 2027-01-01
order: 11
category: Help
aliases:
  - faq
  - help
  - questions
  - support
---

**Simulation scope:** ShopGrade is an educational commerce prototype. This document describes illustrative policy rules, not a real commercial offer or live operations commitment. Demo orders do not collect real money or send physical parcels. Grade can explain the policy but cannot approve or execute a refund, cancellation, return, exchange or real payment.

## Shopping and ordering

**Do I need an account to place an order?**
No. You can check out as a guest with a valid email address. A guest order gets a private confirmation link containing an order access token — keep it confidential. Creating an account lets you save addresses and see order history.

**Are the products and prices real?**
The storefront runs on the ShopGrade demo catalog: 2,000 products across 13 categories including fashion (Men, Women, Boys and Girls), electronics, grocery, furniture, home decor, home and kitchen, beauty and personal care, health and wellness, sports and fitness, pet supplies, books and stationery, automotive and tools and hardware. Product names, brands, descriptions and images come from documented public datasets; prices, discounts, ratings, stock and orders are demo fields stored in the ShopGrade database and used consistently by the storefront, checkout and Grade (the ShopGrade Concierge). The catalog is demo merchandise, not supplier-authoritative data; ratings and review counts are demo fields, and listings marked `UNVERIFIED` cannot be purchased. Before a commercial launch, replace demo fields with supplier-authoritative data.

**Why can I not add an item to my bag?**
The item may be out of stock, archived, or an `UNVERIFIED` listing. Choose an in-stock size or another product. If an item in your bag becomes unavailable, you will see a notice in the bag before checkout.

**How do I find my size?**
Apparel items include size variants (S, M, L, XL) where supported. Select a size on the product page before adding to the bag. You can also ask the shopping assistant for a specific size.

## Payments

**What payment methods can I use?**
Card payments are handled by Stripe when configured. UPI payments are available through Razorpay when configured. Cash on Delivery is available for eligible PIN codes and orders between ₹500 and ₹50,000. Only methods actually available on this deployment are offered at checkout.

**Is Cash on Delivery free?**
Yes, there is no extra COD fee. Pay the delivery partner when your parcel arrives. No payment is collected if you refuse an undelivered COD parcel.

**What happens if my payment fails?**
The order is not confirmed. Any inventory reserved for you is released automatically after 35 minutes, and you can retry checkout from your bag. Temporary bank holds usually clear within 5–7 business days.

**Is my payment information safe?**
ShopGrade never stores full card numbers, CVV or UPI PINs. Payments are processed on Stripe or Razorpay. We never ask for OTPs, PINs or passwords by email or chat.

## Delivery

**How much is delivery?**
Delivery is free on orders of ₹999 or more after discounts. Orders below ₹999 have a flat ₹79 delivery fee.

**How long does delivery take?**
Orders are dispatched within 24–48 business hours. Metro cities usually receive parcels in 2–4 business days after dispatch, other cities in 4–7 business days and remote PIN codes in 7–10 business days.

**How do I track my order?**
Signed-in customers can see order status in **Your account → Orders**. We also email tracking details when the order is marked shipped. Guest orders can be viewed through the private confirmation link received at checkout.

## Cancellations, returns and refunds

**Can I cancel an order?**
Yes, free of charge before it is dispatched. Once the status is SHIPPED, cancellation is not available; you can refuse delivery or return the item after delivery. See the [Cancellation Policy](/policies/cancellation).

**What is the return window?**
Most items can be returned or exchanged within 7 days of delivery. Damaged, wrong or missing items must be reported within 48 hours with photos. See the [Returns & Exchange Policy](/policies/returns).

**How long do refunds take?**
Approved refunds are initiated within 1–2 business days after cancellation or inspection and typically reach your original payment method in 5–7 business days (up to 10 in rare bank delays). COD refunds are paid by UPI or bank transfer. See the [Refund Policy](/policies/refund).

**Can I exchange a T-shirt for another size?**
Yes. The first size exchange for eligible apparel and footwear is free if the new size is in stock. Raise the request within 7 days of delivery.

## Account

**I forgot my password. What should I do?**
Use **Forgot password** on the sign-in page. We email a single-use reset link valid for 30 minutes. For security, the page always shows the same message whether or not an account exists.

**How do I delete my account?**
Go to **Your account → Security** and confirm your password (or type DELETE for Google-only accounts). Deletion is immediate and irreversible; orders are retained for tax/accounting purposes without an active account link. See the [Account Policy](/policies/account).

**Why should I verify my email?**
Verification helps secure your account and ensures order updates reach you. You can resend the verification link from **Your account → Security**.

## Shopping assistant

**What can the assistant do?**
Ask in natural language, for example "Show me a T-shirt in size M under ₹800, best rated with good reviews", "Where is my last order?", "What is your refund timeline?" or "How do I add this to my bag?". It searches the live catalog, compares prices, ratings and reviews, and answers policy questions from ShopGrade's policy pages.

**Does the assistant need an API key to work?**
No. It uses a grounded rules engine by default. If the operator configures an OpenAI-compatible or Ollama endpoint, the assistant can refine the wording while still grounding products, prices, policies and orders in ShopGrade's own data.

**Will the assistant show someone else's orders?**
No. Order lookups require your signed-in session and only return your own orders. Without sign-in, the assistant asks you to sign in and never exposes order details.

## Warranty and support

**What if my product stops working after the return window?**
Eligible electronics, appliances and furniture carry a 6-month limited warranty against manufacturing defects, and some brands offer longer warranties. See the [Warranty Policy](/policies/warranty).

**How do I contact support?**
Email support@shopgrade.example with your order number. We reply within 24–48 business hours, Monday to Saturday, 9:00 AM–7:00 PM IST. Never share OTPs, UPI PINs or card details.
