# KRAFTYN V5.0 — Deployment & Migration Guide

## Safety Rules Before Deployment

1. Do **not** execute schema migrations directly from application runtime requests (`next build` and API routes stay read/schema-check safe).
2. Always back up your InsForge PostgreSQL database before applying DDL changes in production.
3. Verify `.env.local` / Vercel Environment Variables match the environment targets before promoting traffic.

---

## Step 1: Apply the V5.0 PostgreSQL Migration

Run `lib/admin/migrations/004_kraftyn_v5_marketplace.sql` using the InsForge CLI or InsForge Dashboard SQL Editor in a maintenance window or transactional migration step:

```bash
# Example using InsForge CLI (verify active project first)
insforge db query -f lib/admin/migrations/004_kraftyn_v5_marketplace.sql
```

After execution, confirm all 24 new tables and updated columns exist and RLS is active:

```sql
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;
```

---

## Step 2: Optional Seed Data (Skill Assessments)

`skill_assessments` starts empty unless you seed assessment tracks. Insert approved marketplace skill assessments (with `questions_json` formatted cleanly as `{ question, options, correctIndex }`) if you want assessments active immediately on `/dashboard/designer/growth`.

---

## Step 3: Storage Bucket & Env Configuration

Follow `docs/KRAFTYN_EXTERNAL_CONFIGURATION.md` to:
1. Create `kraftyn-public` and `kraftyn-private` buckets in InsForge Storage.
2. Add any third-party secrets (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `GEMINI_API_KEY` or `OPENROUTER_API_KEY`) in Vercel Project Settings -> Environment Variables.

---

## Step 4: Build & Deploy Verification

Run local verification prior to creating any release commit or deployment:

```bash
npx tsc --noEmit
rm -rf .next && npm run build
```

Both commands were executed after the final V5.0 code edits and exited cleanly with code `0` (`93/93` routes compiled). Once migrated and configured in production, run through `docs/KRAFTYN_MANUAL_VERIFICATION_CHECKLIST.md` end-to-end on the target deployment URL.
