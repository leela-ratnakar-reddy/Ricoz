# KRAFTYN V5.0 — External Configuration Guide

This document lists external services and environment configuration required to activate third-party capabilities beyond the core local/PostgreSQL marketplace build.

> **Current Repository Inspection Status:** Checking `.env*` and the InsForge Storage API during implementation confirmed that third-party payment, AI gateway, and external KYC provider keys are **not** currently configured in `.env.local`, and InsForge Storage currently has **0** buckets (`[]`). All corresponding boundaries fail closed safely until configured.

---

## 1. Core Database & Authentication (Already Present)
- `NEXT_PUBLIC_INSFORGE_BASE_URL` — InsForge API base URL (`https://2cbr24z5.us-east.insforge.app`).
- `INSFORGE_SERVICE_ROLE_KEY` / InsForge project credentials — Required server-side for PostgreSQL queries (`lib/admin/db.ts`) and SDK operations.
- Session signing secret configured in existing auth implementation (`lib/auth/userAuth.ts` and `lib/admin/auth.ts`).

---

## 2. Payment Providers (`lib/marketplace/payments.ts` & `/api/webhooks/payments`)

Configure **at least one** payment provider to process real invoice checkouts and verify payment webhooks:

### Stripe
- `STRIPE_SECRET_KEY` (`sk_live_...` or `sk_test_...`) — Enables live Stripe Checkout / PaymentIntent creation.
- `STRIPE_WEBHOOK_SECRET` (`whsec_...`) — Required by `POST /api/webhooks/payments` to verify `Stripe-Signature` HMAC-SHA256 headers (`verifyStripeWebhookSignature`).
- Configure Stripe Dashboard webhook endpoint URL to: `https://<your-domain>/api/webhooks/payments` with events `checkout.session.completed` and `payment_intent.succeeded`.

### Razorpay
- `RAZORPAY_KEY_ID` (`rzp_live_...` or `rzp_test_...`) — Razorpay merchant key ID.
- `RAZORPAY_KEY_SECRET` — Merchant secret for order creation.
- `RAZORPAY_WEBHOOK_SECRET` — Required by `POST /api/webhooks/payments` to verify `X-Razorpay-Signature` HMAC-SHA256 headers (`verifyRazorpayWebhookSignature`).
- Configure Razorpay Dashboard webhook URL to: `https://<your-domain>/api/webhooks/payments` with event `payment.captured`.

---

## 3. InsForge Storage Buckets (`lib/marketplace/storage.ts` & `/api/user/storage`)

Currently, InsForge Storage returns `[]` buckets. Before enabling live binary uploads (avatars, portfolio case study visuals, contract attachments, verification documents, and project deliverables):

1. Create storage buckets in InsForge (`insforge` CLI or dashboard):
   - Public-readable bucket (e.g., `kraftyn-public`) for talent avatars and public portfolio case study assets.
   - Private bucket (e.g., `kraftyn-private`) for verification documents, signed contracts, and confidential project deliverables.
2. Optionally set environment overrides:
   - `INSFORGE_PUBLIC_STORAGE_BUCKET` (defaults to `kraftyn-public`)
   - `INSFORGE_PRIVATE_STORAGE_BUCKET` (defaults to `kraftyn-private`)
3. Until buckets exist, `POST /api/user/storage` returns an explicit configuration status message rather than fabricating upload URLs.

---

## 4. AI Model Gateway (`lib/marketplace/matching.ts` & `/api/ai/marketplace-assist`)

The AI matching engine, proposal assistant, and opportunity brief generator include a deterministic rule-based fallback (`source: "deterministic_engine"`). To enable generative LLM drafting and reasoning enhancements:

- `GEMINI_API_KEY` **or** `OPENROUTER_API_KEY` (already used in V4.2 AI Studio integrations if set in production environment).
- Optional InsForge AI gateway configuration if routing through `@insforge/sdk`.

---

## 5. Email Notifications (`lib/marketplace/notifications.ts`)

- In-app notifications work immediately once `notifications` / `notification_preferences` tables are active.
- Transactional email dispatch invokes InsForge `Emails.send` when configured with a verified sender domain in the InsForge dashboard; failures are caught safely without blocking core API requests.

---

## 6. External KYC / KYB Identity Verification (Optional)

- `PERSONA_API_KEY` (or equivalent KYC provider webhook/secret) — Verification workflows currently collect and store structured submission metadata cleanly in `verification_requests` for human Admin review at `/admin/marketplace`. Adding external KYC requires wiring the chosen provider's hosted session SDK/webhook into `/api/user/verification`.
