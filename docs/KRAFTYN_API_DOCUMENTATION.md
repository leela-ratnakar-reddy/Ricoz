# KRAFTYN V5.0 — API Documentation

## Authentication & Authorization Boundaries

- **User / Company / Talent routes (`/api/user/*`, `/api/ai/marketplace-assist`):** Independently validate the HMAC-SHA256 HTTP-only cookie (`USER_SESSION_COOKIE`) via `requireUserSession()` (`lib/marketplace/dbHelper.ts` -> `getCurrentUserSession()`). Fails closed with `401 Unauthorized` when missing or expired.
- **Admin marketplace routes (`/api/admin/marketplace/*`):** Independently validate Admin RBAC permissions via `requirePermission()` (`lib/admin/auth.ts`).
- **Public discovery routes (`/api/public/*`):** Read-only endpoints returning public non-sensitive fields only (unpublished profiles, unapproved portfolios, and private tables are excluded).
- **Webhook route (`/api/webhooks/payments`):** Verifies cryptographic signatures (`Stripe-Signature` HMAC-SHA256 / `X-Razorpay-Signature` HMAC-SHA256) and fails closed if webhook secrets are missing.

---

## User & Marketplace APIs

### 1. Talent Discovery & Portfolio
- **`GET /api/public/talent`**
  - Query params: `q`, `skills`, `industry`, `location`, `availability`, `remote`, `verified`, `hasPortfolio`, `minExp`, `maxExp`, `minRate`, `maxRate`, `minRating`, `sort`, `page`, `limit`.
  - Returns registered DB talent (where `is_portfolio_public` is not false) merged optionally with the curated catalog, real earned `marketplace_reviews` rating averages (`null` when 0 reviews), and pagination metadata.
- **`GET | POST | PATCH | DELETE /api/user/portfolio`**
  - Public `GET ?userId=...` returns published portfolio items; authenticated owner `GET` returns all items. `POST`, `PATCH`, and `DELETE` manage items in `talent_portfolio_items`.

### 2. Opportunities, Saved Items & Invitations
- **`GET | POST /api/user/projects`** and **`GET | PATCH | DELETE /api/user/projects/[id]`**
  - Create Draft or Discovery opportunities (`description`, `deliverables`, `screening_questions`, `visibility`), pause/reopen/close existing projects, and delete drafts (active projects with applications require closing rather than hard deletion).
- **`GET | POST /api/user/saved-opportunities`**
  - `GET`: returns `{ savedIds, savedOpportunities, invitations }`.
  - `POST`: `{ action: "toggle_save", projectId }` (Talent) or `{ action: "invite", projectId, talentUserId, message }` (Company, dispatches notification).

### 3. Proposals & Workspace Initialization
- **`GET | POST /api/user/applications`** and **`PATCH /api/user/applications/[id]`**
  - Prevents duplicate active proposals for the same `(project_id, talent_user_id)` pair.
  - Supports proposal states: `draft`, `submitted`, `under_review`, `shortlisted`, `interview`, `accepted`, `rejected`, `withdrawn`.
  - Company clarification requests (`requestRevision: true`, `feedback`) notify the applicant.
  - Accepting a proposal atomically and idempotently creates or links the corresponding `marketplace_projects` collaboration workspace.

### 4. Project Collaboration Workspace
- **`GET /api/user/workspace`**
  - Lists workspaces owned by or assigned to the authenticated user.
- **`GET | POST | PATCH /api/user/workspace/[id]`**
  - Restricted strictly to workspace participants (`company_user_id` or `talent_user_id`).
  - Returns project summary, milestones, tasks, deliverables, contracts, invoices, and disputes.
  - Actions:
    - `create_milestone`, `update_milestone` (`submit`, `approve`, `request_revision`)
    - `create_task`, `update_task`
    - `submit_deliverable`, `review_deliverable` (`approved`, `revision_requested`)
    - `update_project_status` (enforces completion/state transitions and recalculates completion percentage server-side)

### 5. Messaging & Safety
- **`GET | POST | PATCH /api/user/conversations`** and **`GET | POST /api/user/conversations/[id]/messages`**
  - Participant-scoped threads, search (`?q=`), per-user archiving (`PATCH`), attachment metadata (`attachmentUrl`, `attachmentName`, `attachmentMime`), and `user_blocks` enforcement before sending messages.
- **`GET | POST | DELETE /api/user/safety`**
  - `POST` `{ action: "report", ... }` inserts into `safety_reports`; `{ action: "block", targetUserId }` inserts into `user_blocks`. `DELETE ?blockedUserId=...` unblocks.

### 6. Trust, Verification, Reviews, Contracts, Invoices & Disputes
- **`GET | POST /api/user/verification`** — Submit verification documents (`identity`, `portfolio_ownership`, `business_registration`, etc.) into `verification_requests`.
- **`GET | POST | PATCH /api/user/reviews`** — Bilateral review submission strictly permitted only when `marketplace_projects.status = 'completed'` and the caller is a participant.
- **`GET | POST | PATCH /api/user/contracts`** and **`GET /api/user/contracts/[id]/pdf`**
  - Drafts agreements, tracks amendment history in `contract_versions`, enforces bilateral `company_accepted_at` & `talent_accepted_at` timestamps before setting `active`, and generates downloadable PDF 1.4 documents via `lib/marketplace/pdf.ts`.
- **`GET | POST | PATCH /api/user/invoices`**, **`GET /api/user/invoices/[id]/pdf`**, and **`POST /api/webhooks/payments`**
  - Calculates platform fees and taxes server-side (`calculateInvoiceTotals()`).
  - Returns explicit provider configuration errors (`503` with `configuredProviders`) if Stripe/Razorpay env keys are absent—never simulates a paid status.
  - `POST /api/webhooks/payments` validates Stripe/Razorpay signatures and records deduplicated `payment_transactions`.
- **`GET | POST | PATCH /api/user/disputes`** — Formal dispute opening and evidence responses tied to participant projects.

### 7. AI Intelligence, Talent Pools, Assessments, Analytics, Storage & Notifications
- **`POST /api/ai/marketplace-assist`**
  - Rate-limited AI endpoint supporting `match_talent`, `recommend_opportunities`, `draft_proposal`, and `generate_opportunity_brief`. Uses configured AI keys (`GEMINI_API_KEY` / `OPENROUTER_API_KEY`) when available or transparent deterministic scoring (`source: "deterministic_engine"`) otherwise.
- **`GET | POST | DELETE /api/user/talent-pools`** — Private company hiring pools (`create_pool`, `add_member`, delete pool/member).
- **`GET | POST /api/user/assessments`** — Lists assessments without exposing answer keys; grades submitted answers server-side.
- **`GET | POST /api/user/referrals`** — Generates referral codes and attributes referred signups while rejecting self-referrals.
- **`GET /api/user/analytics`** — Returns real PostgreSQL-backed KPI counts (`activeProjects`, `totalProposals`, `acceptedProposals`, `completedProjects`, `invoicedCents`, `paidCents`, `averageRating`, `reviewCount`, `profileViews`).
- **`GET | PATCH /api/user/notifications`** — Notifications feed + `notification_preferences` persistence.
- **`GET | POST /api/user/storage`** — Validates MIME type & size (`10 MB` cap), enforces user ownership, checks bucket readiness via `lib/marketplace/storage.ts`, and logs uploads to `storage_files`.
- **`PATCH /api/user/profile`** — Extended to persist talent `availabilityCalendar`, `workExperience`, `achievements`, `isPortfolioPublic`, `remotePreference`, `employmentType`, and company `description`, `companySize`, `registrationNumber`.

---

## Admin Marketplace Operations APIs (`/api/admin/marketplace/*`)
- **`GET | PATCH /api/admin/marketplace/verifications`** (`users.view` / `users.manage`) — Approve or reject Talent and Company verification requests (`verified_badge_label` / `verified_company` sync + user notification + audit log).
- **`GET | PATCH /api/admin/marketplace/disputes`** (`support.view` / `support.edit`) — Review and resolve/dismiss workspace disputes with resolution summaries.
- **`GET | PATCH /api/admin/marketplace/moderation`** (`users.view` / `users.manage`) — Inspect and resolve `safety_reports`, hide/remove abusive reviews, or suspend reported users.
- **`GET | PATCH /api/admin/marketplace/oversight`** (`reports.view` / `users.manage`) — Marketplace totals (projects, milestones, contracts, invoices, transactions) + manual invoice/project intervention controls.
