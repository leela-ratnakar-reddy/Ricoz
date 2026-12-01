# KRAFTYN V5.0 — Manual Verification Checklist

Use this checklist after applying `lib/admin/migrations/004_kraftyn_v5_marketplace.sql` to staging/production and configuring any desired environment keys.

---

## Pre-Flight Checks
- [ ] Confirm `004_kraftyn_v5_marketplace.sql` applied cleanly in PostgreSQL and all 24 new tables exist with RLS enabled.
- [ ] Confirm InsForge Storage buckets exist if file upload testing will be performed (`KRAFTYN_EXTERNAL_CONFIGURATION.md`).
- [ ] Confirm user/admin signing secrets and InsForge credentials are set in `.env.local` / Vercel.

---

## 1. Public Discovery & Talent Profile Flows
- [ ] Open `/talent`, test keyword search, discipline/industry filters, **Verified Only**, **With Portfolio**, and pagination controls.
- [ ] Open `/talent/[id]` for both a curated profile and a newly registered Talent account with `is_portfolio_public = true`; verify bio, availability badge, portfolio case studies, and verified reviews render cleanly.
- [ ] Toggle **Public Portfolio Visibility** off in `/dashboard/designer/profile` and verify the talent profile is excluded from public `GET /api/public/talent`.

## 2. Opportunity Creation, AI Brief & Proposal Lifecycle
- [ ] Sign in as a **Company**, navigate to `/dashboard/company/projects/new`, enter a rough brief idea, click **Generate Structured Brief**, and confirm structured fields populate cleanly.
- [ ] Save a brief as **Draft**, verify it is hidden from Talent browse, then create or publish an active brief.
- [ ] Sign in as **Talent**, navigate to `/dashboard/designer/opportunities`, bookmark an opportunity, open **Submit Proposal**, run **AI Proposal Assistant**, and submit a proposal.
- [ ] Attempt to submit a second active proposal to the same project and confirm duplicate prevention blocks it.
- [ ] Test **Withdraw Proposal** on a pending proposal and confirm status updates to `withdrawn`.
- [ ] Sign back in as **Company**, open `/dashboard/company/projects/[id]`, test **Pause / Reopen**, **Shortlist**, **Request Clarification**, and **Accept & Start Workspace**.

## 3. Project Collaboration Workspace (Two-Party E2E)
- [ ] Open `/dashboard/company/workspace` and `/dashboard/designer/workspace` and verify only project participants can access the workspace (`GET /api/user/workspace/[id]` returns `403` for unrelated accounts).
- [ ] Create a milestone, submit completion as Talent, approve or request revision as Company, and verify `completion_percentage` recalculates.
- [ ] Create and move tasks (`todo` -> `in_progress` -> `review` -> `done`).
- [ ] Submit a versioned deliverable and verify version numbering increments (`v1`, `v2`).
- [ ] Draft a contract, amend it (verify `contract_versions` logs revision), accept from both Company and Talent accounts, and download `/api/user/contracts/[id]/pdf`.
- [ ] Create an invoice (`POST /api/user/invoices`), download `/api/user/invoices/[id]/pdf`, and confirm checkout fails safely with explicit configuration status when Stripe/Razorpay keys are unset.
- [ ] Mark project `completed`, submit bilateral two-sided reviews (`/api/user/reviews`), and verify duplicate review submission is rejected.

## 4. Messaging, Safety, Verification, Growth & Talent Pools
- [ ] Test thread search, archive/unarchive, Report User, and Block User in `/dashboard/company/messages` and `/dashboard/designer/messages`; confirm blocked users cannot send messages in `POST /api/user/conversations/[id]/messages`.
- [ ] In `/dashboard/company/shortlist`, create a **Private Talent Pool**, add a shortlisted candidate with internal notes, and open the **Compare Selected** modal.
- [ ] In `/dashboard/designer/growth`, attempt a skill assessment and confirm `/api/user/assessments` grades server-side without returning answer keys in `GET`, and generate a referral code (confirm self-referral is rejected).
- [ ] Submit a verification request in `/dashboard/designer/growth` or `/dashboard/company/trust`.

## 5. Admin Marketplace Portal
- [ ] Sign in at `/admin/login` and open `/admin/marketplace`.
- [ ] Approve/reject the test verification request and confirm notification dispatch and `verified_badge_label` / `verified_company` sync.
- [ ] Review safety reports, disputes, and financial oversight totals, and verify unauthorized non-admin sessions receive `401`/`403` from `/api/admin/marketplace/*`.
