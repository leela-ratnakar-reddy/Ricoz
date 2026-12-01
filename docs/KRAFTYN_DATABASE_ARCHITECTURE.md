# KRAFTYN V5.0 — Database Architecture

## Overview

KRAFTYN runs on **InsForge PostgreSQL** (`@insforge/sdk`) accessed through `lib/admin/db.ts` (`getDb()`).  
All existing V4.x tables remain intact and backwards-compatible. The V5.0 upgrade introduces an additive, idempotent PostgreSQL migration script at:

- `lib/admin/migrations/004_kraftyn_v5_marketplace.sql`

> **Migration Status Note:** In accordance with production safety rules, `004_kraftyn_v5_marketplace.sql` has **not** been executed against the production InsForge database during development. Every V5.0 API route inspects schema errors via `isMissingSchemaError()` in `lib/marketplace/dbHelper.ts` and degrades gracefully (`200` empty collections on read or `503` structured `pendingMigration: true` on writes requiring unmigrated tables) until the migration is applied.

---

## Existing Tables Extended in `004_kraftyn_v5_marketplace.sql`

| Table | V5.0 Column Additions | Purpose |
| :--- | :--- | :--- |
| `public.talent_profiles` | `availability_calendar`, `work_experience`, `achievements`, `is_portfolio_public`, `remote_preference`, `employment_type`, `verified_badge_label`, `profile_views` | Structured availability calendar, experience history, public portfolio visibility toggle, work mode, and earned verification labels |
| `public.company_profiles` | `description`, `company_size`, `registration_number`, `verified_company` | Company bio, headcount metadata, registration tracking, and company verification flag |
| `public.client_projects` | `description`, `deliverables`, `screening_questions`, `visibility`, `is_draft`, `paused_at`, `closed_at`, `work_mode`, `location`, `experience_level`, `project_type`, `budget_min`, `budget_max` | Full marketplace brief lifecycle (Draft / Active / Paused / Closed), screening questions, budget bounds, and visibility |
| `public.project_applications` | `cover_letter`, `proposed_budget`, `estimated_timeline`, `relevant_experience`, `attachments`, `milestone_plan`, `revision_requested`, `company_feedback`, `updated_at`, `withdrawn_at` | Rich proposal workflow, revision requests, company feedback, and withdrawal timestamps |
| `public.conversations` | `project_id`, `is_archived_by_company`, `is_archived_by_talent` | Project thread context and per-participant conversation archiving |
| `public.messages` | `attachment_url`, `attachment_name`, `attachment_mime`, `message_type` | Attachment metadata and structured system/proposal message types |

---

## New Tables Defined in `004_kraftyn_v5_marketplace.sql`

### Phase 1 — Discovery, Proposals & Project Collaboration
1. **`public.talent_portfolio_items`** — Multi-project talent portfolio case studies (`title`, `category`, `client_name`, `summary`, `problem_solved`, `outcomes`, `skills_used`, `cover_image_url`, `attachment_urls`, `project_url`, `is_featured`, `is_public`).
2. **`public.saved_opportunities`** — Talent bookmarked opportunities (`user_id`, `project_id`, unique constraint).
3. **`public.opportunity_invitations`** — Direct company invitations sent to specific talent (`project_id`, `company_user_id`, `talent_user_id`, `message`, `status`).
4. **`public.company_talent_pools`** — Private hiring pools created by companies (`company_user_id`, `name`, `description`, `category`).
5. **`public.company_talent_pool_members`** — Pool roster entries with internal company notes (`pool_id`, `talent_user_id`, `notes`).
6. **`public.marketplace_projects`** — Active engagement workspace container initialized idempotently when a proposal is accepted (`application_id`, `opportunity_id`, `company_user_id`, `talent_user_id`, `title`, `status`, `completion_percentage`, `agreed_budget`, `currency`).
7. **`public.project_milestones`** — Ordered milestone schedule with amounts, due dates, approval timestamps, and revision reasons.
8. **`public.project_tasks`** — Kanban/checklist collaboration tasks (`todo`, `in_progress`, `review`, `done`, priority, assignee, due date).
9. **`public.project_deliverables`** — Versioned deliverable submissions (`version_number`, `file_url`, `file_key`, `external_link`, `approval_status`, `review_notes`).

### Phase 2 — Trust, Verification, Contracts, Payments & Disputes
10. **`public.verification_requests`** — Structured talent & company verification packets (`subject_type`, `status`, `document_type`, `document_url`, `document_key`, `government_id_last4`, `registration_number`, `reviewed_by`, `reviewer_notes`).
11. **`public.marketplace_reviews`** — Bilateral reviews strictly gated on completed `marketplace_projects` (`overall_rating`, `communication_rating`, `quality_rating`, `timeliness_rating`, `would_work_again`, `moderation_status`). Unique constraint prevents duplicate reviews per reviewer per project.
12. **`public.marketplace_contracts`** — Service agreements with bilateral acceptance tracking (`company_accepted_at`, `talent_accepted_at`, `company_accepted_by`, `talent_accepted_by`, `terms_text`, `payment_terms`, `status`, `version_number`).
13. **`public.contract_versions`** — Immutable audit history of contract amendments (`contract_id`, `version_number`, `terms_snapshot`, `change_summary`, `created_by`).
14. **`public.marketplace_invoices`** — Invoices linked to workspaces/milestones with server-calculated `subtotal_cents`, `platform_fee_cents`, `tax_cents`, `total_cents`, currency, due date, and `payment_provider`.
15. **`public.payment_transactions`** — Immutable payment ledger (`invoice_id`, `provider`, `provider_payment_id`, `webhook_event_id`, `amount_cents`, `currency`, `status`, `raw_event`). Unique `webhook_event_id` enforces webhook idempotency.
16. **`public.marketplace_disputes`** — Formal dispute resolution records (`project_id`, `opened_by`, `reason`, `category`, `evidence_urls`, `status`, `resolution_summary`, `resolved_by`).
17. **`public.safety_reports`** — User/content moderation queue (`reporter_id`, `target_user_id`, `target_type`, `reason`, `status`, `moderator_notes`).
18. **`public.user_blocks`** — Direct messaging and interaction blocks (`blocker_id`, `blocked_id`, `reason`).

### Phase 3 — Assessments, Referrals, Notifications & Storage
19. **`public.skill_assessments`** — Platform-managed skill tests (`slug`, `title`, `skill_category`, `passing_score`, `questions_json` with server-side answer keys).
20. **`public.assessment_attempts`** — Graded talent attempts (`assessment_id`, `user_id`, `score`, `passed`, `answers_json`, `badge_label`).
21. **`public.referral_codes`** — Unique per-user referral codes (`user_id`, `code`).
22. **`public.referrals`** — Referral attribution records (`referrer_user_id`, `referred_user_id`, `referral_code`, `status`).
23. **`public.notification_preferences`** — Per-user email and in-app channel toggles (`email_proposals`, `email_messages`, `email_milestones`, `email_contracts`, `email_disputes`, `in_app_enabled`).
24. **`public.storage_files`** — File storage catalog tracking public vs private asset visibility (`owner_user_id`, `bucket_name`, `object_key`, `public_url`, `mime_type`, `size_bytes`, `is_private`, `entity_type`, `entity_id`).

---

## Row-Level Security (RLS) & Access Model

- All existing V4 tables in the connected InsForge PostgreSQL instance have RLS enabled.
- All 24 new tables in `004_kraftyn_v5_marketplace.sql` enable RLS (`ENABLE ROW LEVEL SECURITY`) with service-role / owner-scoped policies matching the existing architecture (`lib/admin/db.ts` executes server-side parameterized queries using server credentials; direct client access stays denied unless owned via `auth.uid()`).
- Sensitive keys (e.g., `skill_assessments.questions_json` `correctIndex` fields) are explicitly stripped server-side before returning assessment prompts in `app/api/user/assessments/route.ts`.
