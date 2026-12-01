-- ==============================================================================
-- KRAFTYN V5.0 — Migration 004: Complete Talent Marketplace Architecture
-- Target Database: InsForge PostgreSQL
-- Rules:
--   1. Reuses all existing tables (user_profiles, talent_profiles, company_profiles,
--      client_projects, project_applications, user_shortlists, conversations,
--      messages, notifications, tasks, audit_logs).
--   2. Do NOT execute automatically against production without DBA review.
--   3. All new tables include primary keys, foreign keys, constraints, indexes,
--      and Row Level Security (RLS) policies.
-- ==============================================================================

-- ==============================================================================
-- PART 1: EXTEND EXISTING CORE TABLES SAFELY
-- ==============================================================================

-- 1.1 Extend talent_profiles for discovery, availability calendar & public portfolios
ALTER TABLE public.talent_profiles
  ADD COLUMN IF NOT EXISTS specializations JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS employment_type TEXT NOT NULL DEFAULT 'freelance',
  ADD COLUMN IF NOT EXISTS remote_preference TEXT NOT NULL DEFAULT 'remote',
  ADD COLUMN IF NOT EXISTS industry_focus JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'UTC',
  ADD COLUMN IF NOT EXISTS working_hours TEXT,
  ADD COLUMN IF NOT EXISTS available_from DATE,
  ADD COLUMN IF NOT EXISTS availability_duration TEXT,
  ADD COLUMN IF NOT EXISTS work_experience JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS achievements JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS public_slug TEXT,
  ADD COLUMN IF NOT EXISTS profile_views INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE UNIQUE INDEX IF NOT EXISTS idx_talent_profiles_public_slug
  ON public.talent_profiles(public_slug) WHERE public_slug IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_talent_profiles_availability ON public.talent_profiles(availability);
CREATE INDEX IF NOT EXISTS idx_talent_profiles_remote ON public.talent_profiles(remote_preference);
CREATE INDEX IF NOT EXISTS idx_talent_profiles_last_active ON public.talent_profiles(last_active_at DESC);

-- 1.2 Extend company_profiles for business verification distinct from email verification
ALTER TABLE public.company_profiles
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS registration_number TEXT,
  ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'unverified'
    CHECK (verification_status IN ('unverified', 'pending', 'verified', 'rejected', 'suspended')),
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_company_profiles_verification ON public.company_profiles(verification_status);

-- 1.3 Extend client_projects (opportunities) for full job marketplace fields
ALTER TABLE public.client_projects
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS required_skills JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS preferred_skills JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS experience_level TEXT NOT NULL DEFAULT 'senior',
  ADD COLUMN IF NOT EXISTS budget_type TEXT NOT NULL DEFAULT 'fixed' CHECK (budget_type IN ('fixed', 'hourly')),
  ADD COLUMN IF NOT EXISTS min_budget NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS max_budget NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS duration TEXT,
  ADD COLUMN IF NOT EXISTS deadline TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS work_arrangement TEXT NOT NULL DEFAULT 'remote' CHECK (work_arrangement IN ('remote', 'hybrid', 'onsite')),
  ADD COLUMN IF NOT EXISTS openings INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS category TEXT,
  ADD COLUMN IF NOT EXISTS required_deliverables JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS screening_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS moderation_status TEXT NOT NULL DEFAULT 'approved' CHECK (moderation_status IN ('pending', 'approved', 'flagged', 'removed'));

CREATE INDEX IF NOT EXISTS idx_client_projects_status ON public.client_projects(status);
CREATE INDEX IF NOT EXISTS idx_client_projects_company ON public.client_projects(company_user_id);
CREATE INDEX IF NOT EXISTS idx_client_projects_arrangement ON public.client_projects(work_arrangement);

-- 1.4 Extend project_applications for full proposals & history
ALTER TABLE public.project_applications
  ADD COLUMN IF NOT EXISTS pricing_model TEXT NOT NULL DEFAULT 'fixed',
  ADD COLUMN IF NOT EXISTS delivery_time TEXT,
  ADD COLUMN IF NOT EXISTS relevant_skills JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS portfolio_item_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS proposed_milestones JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS screening_answers JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS company_feedback TEXT,
  ADD COLUMN IF NOT EXISTS revision_requested BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS status_history JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS idx_project_applications_active_unique
  ON public.project_applications(project_id, talent_user_id)
  WHERE status NOT IN ('withdrawn', 'rejected');

-- 1.5 Extend conversations & messages for opportunity context, attachments & archiving
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS opportunity_id UUID REFERENCES public.client_projects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_archived_a BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_archived_b BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb;

-- ==============================================================================
-- PART 2: NEW V5.0 MARKETPLACE TABLES
-- ==============================================================================

-- 2.1 Talent Portfolio Items (Module 1, Module 17)
CREATE TABLE IF NOT EXISTS public.talent_portfolio_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  talent_user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Brand Identity',
  description TEXT,
  client_name TEXT,
  year TEXT,
  media_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  external_url TEXT,
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  view_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_talent_portfolio_user ON public.talent_portfolio_items(talent_user_id);

-- 2.2 Saved Opportunities (Module 2)
CREATE TABLE IF NOT EXISTS public.saved_opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  talent_user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.client_projects(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (talent_user_id, project_id)
);

-- 2.3 Opportunity Invitations (Module 2)
CREATE TABLE IF NOT EXISTS public.opportunity_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.client_projects(id) ON DELETE CASCADE,
  company_user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  talent_user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  message TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, talent_user_id)
);

-- 2.4 Private Company Talent Pools (Module 19)
CREATE TABLE IF NOT EXISTS public.company_talent_pools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  category TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_company_talent_pools_company ON public.company_talent_pools(company_user_id);

CREATE TABLE IF NOT EXISTS public.company_talent_pool_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id UUID NOT NULL REFERENCES public.company_talent_pools(id) ON DELETE CASCADE,
  talent_user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  notes TEXT,
  added_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (pool_id, talent_user_id)
);

-- 2.5 Active Marketplace Projects & Collaboration Workspace (Module 4)
CREATE TABLE IF NOT EXISTS public.marketplace_projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id UUID REFERENCES public.client_projects(id) ON DELETE SET NULL,
  proposal_id UUID UNIQUE REFERENCES public.project_applications(id) ON DELETE SET NULL,
  company_user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  talent_user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  budget_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'on_hold', 'under_review', 'completed', 'cancelled', 'disputed')),
  start_date DATE,
  expected_completion DATE,
  completion_percentage INTEGER NOT NULL DEFAULT 0 CHECK (completion_percentage BETWEEN 0 AND 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_marketplace_projects_company ON public.marketplace_projects(company_user_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_projects_talent ON public.marketplace_projects(talent_user_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_projects_status ON public.marketplace_projects(status);

-- 2.6 Project Milestones (Module 4)
CREATE TABLE IF NOT EXISTS public.project_milestones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  marketplace_project_id UUID NOT NULL REFERENCES public.marketplace_projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  due_date TIMESTAMPTZ,
  amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'in_progress', 'submitted', 'revision_requested', 'approved')),
  deliverables JSONB NOT NULL DEFAULT '[]'::jsonb,
  revision_count INTEGER NOT NULL DEFAULT 0,
  order_index INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_project_milestones_project ON public.project_milestones(marketplace_project_id);

-- 2.7 Project Workspace Tasks (Module 4)
CREATE TABLE IF NOT EXISTS public.project_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  marketplace_project_id UUID NOT NULL REFERENCES public.marketplace_projects(id) ON DELETE CASCADE,
  milestone_id UUID REFERENCES public.project_milestones(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  assignee_user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'review', 'completed')),
  due_date TIMESTAMPTZ,
  dependencies JSONB NOT NULL DEFAULT '[]'::jsonb,
  comments JSONB NOT NULL DEFAULT '[]'::jsonb,
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_project_tasks_project ON public.project_tasks(marketplace_project_id);

-- 2.8 Project Deliverables & Revision History (Module 4)
CREATE TABLE IF NOT EXISTS public.project_deliverables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  marketplace_project_id UUID NOT NULL REFERENCES public.marketplace_projects(id) ON DELETE CASCADE,
  milestone_id UUID REFERENCES public.project_milestones(id) ON DELETE SET NULL,
  submitted_by UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  notes TEXT,
  files JSONB NOT NULL DEFAULT '[]'::jsonb,
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'approved', 'revision_requested')),
  reviewer_feedback TEXT,
  reviewed_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_project_deliverables_project ON public.project_deliverables(marketplace_project_id);

-- 2.9 Verification Requests (Modules 6, 7)
CREATE TABLE IF NOT EXISTS public.verification_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  account_type TEXT NOT NULL CHECK (account_type IN ('talent', 'company')),
  category TEXT NOT NULL CHECK (category IN ('professional_profile', 'portfolio', 'identity_provider', 'skill', 'company_business')),
  submitted_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  documents JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'more_info_requested', 'approved', 'rejected')),
  reviewer_admin_id UUID REFERENCES public.admin_users(id) ON DELETE SET NULL,
  reviewer_notes TEXT,
  history JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_verification_requests_user ON public.verification_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_verification_requests_status ON public.verification_requests(status);

-- 2.10 Two-Sided Reviews & Ratings (Module 8)
CREATE TABLE IF NOT EXISTS public.marketplace_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  marketplace_project_id UUID NOT NULL REFERENCES public.marketplace_projects(id) ON DELETE CASCADE,
  reviewer_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  reviewee_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  reviewer_role TEXT NOT NULL CHECK (reviewer_role IN ('company', 'talent')),
  overall_rating INTEGER NOT NULL CHECK (overall_rating BETWEEN 1 AND 5),
  criteria_ratings JSONB NOT NULL DEFAULT '{}'::jsonb,
  written_feedback TEXT NOT NULL,
  company_response TEXT,
  is_reported BOOLEAN NOT NULL DEFAULT FALSE,
  moderation_status TEXT NOT NULL DEFAULT 'published' CHECK (moderation_status IN ('published', 'hidden', 'removed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (marketplace_project_id, reviewer_id),
  CHECK (reviewer_id <> reviewee_id)
);
CREATE INDEX IF NOT EXISTS idx_marketplace_reviews_reviewee ON public.marketplace_reviews(reviewee_id);

-- 2.11 Contracts & Versioning (Module 9)
CREATE TABLE IF NOT EXISTS public.marketplace_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  marketplace_project_id UUID NOT NULL REFERENCES public.marketplace_projects(id) ON DELETE CASCADE,
  proposal_id UUID REFERENCES public.project_applications(id) ON DELETE SET NULL,
  company_user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  talent_user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  scope_of_work TEXT NOT NULL,
  deliverables JSONB NOT NULL DEFAULT '[]'::jsonb,
  milestones JSONB NOT NULL DEFAULT '[]'::jsonb,
  payment_terms TEXT NOT NULL,
  start_date DATE,
  end_date DATE,
  revision_conditions TEXT,
  cancellation_terms TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_acceptance', 'changes_requested', 'active', 'completed', 'terminated')),
  company_accepted_at TIMESTAMPTZ,
  talent_accepted_at TIMESTAMPTZ,
  company_acceptance_ip TEXT,
  talent_acceptance_ip TEXT,
  current_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.contract_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id UUID NOT NULL REFERENCES public.marketplace_contracts(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  snapshot JSONB NOT NULL,
  change_summary TEXT,
  created_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.12 Invoices & Payment Transactions (Module 10)
CREATE TABLE IF NOT EXISTS public.marketplace_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number TEXT NOT NULL UNIQUE,
  marketplace_project_id UUID NOT NULL REFERENCES public.marketplace_projects(id) ON DELETE CASCADE,
  milestone_id UUID REFERENCES public.project_milestones(id) ON DELETE SET NULL,
  company_user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  talent_user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  line_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0,
  tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'paid', 'failed', 'refunded', 'cancelled')),
  due_date DATE,
  paid_at TIMESTAMPTZ,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES public.marketplace_invoices(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('stripe', 'razorpay', 'unconfigured')),
  provider_reference TEXT,
  amount NUMERIC(12, 2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'paid', 'failed', 'refunded', 'cancelled')),
  idempotency_key TEXT NOT NULL UNIQUE,
  webhook_verified BOOLEAN NOT NULL DEFAULT FALSE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.13 Disputes (Module 11)
CREATE TABLE IF NOT EXISTS public.marketplace_disputes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_ref TEXT NOT NULL UNIQUE,
  marketplace_project_id UUID NOT NULL REFERENCES public.marketplace_projects(id) ON DELETE CASCADE,
  opened_by UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  respondent_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('deliverable_quality', 'milestone_delay', 'payment_dispute', 'scope_creep', 'communication', 'other')),
  description TEXT NOT NULL,
  evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  responses JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'under_review', 'awaiting_response', 'escalated', 'resolved', 'closed')),
  assigned_admin_id UUID REFERENCES public.admin_users(id) ON DELETE SET NULL,
  resolution_notes TEXT,
  outcome TEXT,
  status_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.14 Safety Reports & User Blocking (Module 12)
CREATE TABLE IF NOT EXISTS public.safety_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('user', 'company', 'opportunity', 'message', 'portfolio', 'review', 'payment_request')),
  target_id TEXT NOT NULL,
  category TEXT NOT NULL,
  reason TEXT NOT NULL,
  evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'under_review', 'action_taken', 'dismissed', 'appealed')),
  admin_reviewer_id UUID REFERENCES public.admin_users(id) ON DELETE SET NULL,
  moderation_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

-- 2.15 Skill Assessments (Module 16)
CREATE TABLE IF NOT EXISTS public.skill_assessments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  skill_name TEXT NOT NULL,
  description TEXT,
  duration_minutes INTEGER NOT NULL DEFAULT 20,
  passing_score INTEGER NOT NULL DEFAULT 70,
  questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by_admin_id UUID REFERENCES public.admin_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.assessment_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id UUID NOT NULL REFERENCES public.skill_assessments(id) ON DELETE CASCADE,
  talent_user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  score INTEGER,
  passed BOOLEAN,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'graded')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at TIMESTAMPTZ
);

-- 2.16 Referral System (Module 21)
CREATE TABLE IF NOT EXISTS public.referral_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  reward_policy_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  referred_user_id UUID NOT NULL UNIQUE REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  referral_code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'qualified', 'rejected')),
  reward_status TEXT NOT NULL DEFAULT 'not_eligible' CHECK (reward_status IN ('not_eligible', 'pending_approval', 'approved', 'issued')),
  reward_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  admin_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (referrer_id <> referred_user_id)
);

-- 2.17 Notification Preferences & Secure Storage Metadata (Part 5, Part 8)
CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id UUID PRIMARY KEY REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  email_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  in_app_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.storage_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  bucket TEXT NOT NULL,
  object_key TEXT NOT NULL,
  file_url TEXT,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'private')),
  entity_type TEXT,
  entity_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==============================================================================
-- PART 3: ENABLE ROW LEVEL SECURITY (RLS) & POLICIES ON ALL NEW TABLES
-- ==============================================================================

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'talent_portfolio_items', 'saved_opportunities', 'opportunity_invitations',
    'company_talent_pools', 'company_talent_pool_members', 'marketplace_projects',
    'project_milestones', 'project_tasks', 'project_deliverables',
    'verification_requests', 'marketplace_reviews', 'marketplace_contracts',
    'contract_versions', 'marketplace_invoices', 'payment_transactions',
    'marketplace_disputes', 'safety_reports', 'user_blocks',
    'skill_assessments', 'assessment_attempts', 'referral_codes',
    'referrals', 'notification_preferences', 'storage_files'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
  END LOOP;
END $$;

-- Own-record and participant policies
CREATE POLICY "Talent manage own portfolio" ON public.talent_portfolio_items
  FOR ALL TO authenticated USING (talent_user_id = auth.uid() OR is_public = TRUE)
  WITH CHECK (talent_user_id = auth.uid());

CREATE POLICY "Talent manage saved opportunities" ON public.saved_opportunities
  FOR ALL TO authenticated USING (talent_user_id = auth.uid()) WITH CHECK (talent_user_id = auth.uid());

CREATE POLICY "Participants view opportunity invitations" ON public.opportunity_invitations
  FOR ALL TO authenticated USING (company_user_id = auth.uid() OR talent_user_id = auth.uid())
  WITH CHECK (company_user_id = auth.uid() OR talent_user_id = auth.uid());

CREATE POLICY "Company private talent pools" ON public.company_talent_pools
  FOR ALL TO authenticated USING (company_user_id = auth.uid()) WITH CHECK (company_user_id = auth.uid());

CREATE POLICY "Company private pool members" ON public.company_talent_pool_members
  FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.company_talent_pools p WHERE p.id = pool_id AND p.company_user_id = auth.uid())
  );

CREATE POLICY "Project participants access projects" ON public.marketplace_projects
  FOR ALL TO authenticated USING (company_user_id = auth.uid() OR talent_user_id = auth.uid());

CREATE POLICY "Project participants access milestones" ON public.project_milestones
  FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.marketplace_projects p WHERE p.id = marketplace_project_id AND (p.company_user_id = auth.uid() OR p.talent_user_id = auth.uid()))
  );

CREATE POLICY "Project participants access tasks" ON public.project_tasks
  FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.marketplace_projects p WHERE p.id = marketplace_project_id AND (p.company_user_id = auth.uid() OR p.talent_user_id = auth.uid()))
  );

CREATE POLICY "Project participants access deliverables" ON public.project_deliverables
  FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.marketplace_projects p WHERE p.id = marketplace_project_id AND (p.company_user_id = auth.uid() OR p.talent_user_id = auth.uid()))
  );

CREATE POLICY "Users manage own verification requests" ON public.verification_requests
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY "Public published reviews or participants" ON public.marketplace_reviews
  FOR SELECT TO authenticated USING (moderation_status = 'published' OR reviewer_id = auth.uid() OR reviewee_id = auth.uid());

CREATE POLICY "Participants view contracts" ON public.marketplace_contracts
  FOR ALL TO authenticated USING (company_user_id = auth.uid() OR talent_user_id = auth.uid());

CREATE POLICY "Participants view invoices" ON public.marketplace_invoices
  FOR SELECT TO authenticated USING (company_user_id = auth.uid() OR talent_user_id = auth.uid());

CREATE POLICY "Participants access disputes" ON public.marketplace_disputes
  FOR ALL TO authenticated USING (opened_by = auth.uid() OR respondent_id = auth.uid());

CREATE POLICY "Users manage own blocks" ON public.user_blocks
  FOR ALL TO authenticated USING (blocker_id = auth.uid()) WITH CHECK (blocker_id = auth.uid());

CREATE POLICY "Users view own referral codes" ON public.referral_codes
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users manage notification preferences" ON public.notification_preferences
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users access own or permitted storage files" ON public.storage_files
  FOR SELECT TO authenticated USING (owner_id = auth.uid() OR visibility = 'public');
