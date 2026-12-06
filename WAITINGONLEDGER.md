# WAITING ON LEDGER

Everything the code is waiting for that only a person (or a decision) can
unblock: migrations, edge-function deploys, secrets and API keys, accounts,
domain, billing, legal. **If it is not in the code and not done, it is here.**

## How to keep this honest (agents: this is a standing duty)

- Update this file **in the same commit** as anything that changes a row:
  adding a migration, changing an edge function, reading a new env var or
  secret, touching billing/email/push, merging or opening a PR that needs a
  follow-up step.
- Every row has an owner, a status and a **Last verified** date. A date means
  someone checked production (or the dashboard) that day, not that the code
  says so. Rows verified from memory or old docs say `unverified`.
- When something is done, move the row to **Done** with the date. Never delete it.
- Production wins over this file. Verify before acting. Historical migration
  notes are in `archive/supabase/`; do not use them as current production status.
- Do not use `supabase db push` (migration history has drifted: production
  records its own timestamps). Apply single migrations and keep the file in
  `supabase/migrations/`.

Status key: **BLOCKED** needs you · **READY** one command away · **DECISION**
needs a call · **UNVERIFIED** probably true, nobody checked recently.

Last full review: **2026-10-06** (production migrations and edge-function list
read directly that day; secrets are not readable by an agent, so every secret
row is UNVERIFIED until you run `supabase secrets list`).

---

## 1. Do these first (shipping blockers)

| # | What | Status | Who | Command / where | Why it matters |
|---|------|--------|-----|-----------------|----------------|
| - | Nothing open. Mail (4.2) waits on the domain. | | | | |

## 2. Migrations

Production has 64 migrations recorded (2026-10-13, after `drop_legacy_leaderboard_overload`)
and the repo has 64 files in `supabase/migrations/`. They match
one to one by name; many carry different timestamps because they were applied
through the dashboard/API (the known history drift). **One is pending:**
`20261028000000_class_misconception_map.sql` (below), held for the privacy
review in 6.11. Three more were applied 2026-11-08 through the MCP
`apply_migration` (so production records them with that day's timestamps).

| Migration | Status | Notes |
|-----------|--------|-------|
| `20261111000000_material_position.sql` | **Applied 2026-11-11** through MCP `apply_migration` (recorded as `material_position`). Verified the same day: `position` is an integer, nullable, and null on all 54 existing lessons. | `materials.position`: a lesson's place in its subject, so a subject's page lists lessons as an ordered path and the student can move one up or down. Additive, nullable, nothing backfilled; under materials' existing owner-only policy. Still **UNVERIFIED**: move a lesson on a real account and reload on a second device. Revert: `alter table public.materials drop column if exists position;` |
| `20261111010000_tutor_memory.sql` | **Applied 2026-11-11** through MCP `apply_migration` (recorded as `tutor_memory`). Verified the same day: table exists with 0 rows, RLS on, four policies (select/insert/update/delete, `authenticated`, own rows), both indexes; the security advisor raised nothing for it. | `tutor_memory`: one row per lesson a student has asked the tutor about (lesson title, subject, count, last time). Nothing they typed and nothing the tutor said. RLS: own rows only, select/insert/update/delete; rows go with the lesson and the account. The student sees and deletes the list in Settings > Privacy and AI and can switch it off (synced setting `tutorMemory`). The privacy notice, the terms and the static `privacy.html` describe it (updated 2026-11-11; not reviewed by a lawyer). `tutor_memory` is in the data export. Still **UNVERIFIED**: ask the tutor on a lesson, see the row in Settings on another device, remove it. Revert: `drop table if exists public.tutor_memory;` |
| `20261109000000_learner_signals.sql` | **Not applied, READY** (written 2026-11-09, branch `daily-return`, not committed) | `learner_signals`: what a student does with what Learnora writes. It records how each Learn part went (with the learner style it was taught in), which "explain it another way" they pick, and the one helpful / not-quite rating at the end of a lesson. Owner-only RLS (select/insert/delete own), deleted with the account, included in the data export. `webapp/src/api/learnerSignals.ts` turns the ratings into prompt lines and the results into a learner-style suggestion in Settings > Study. **Not needed for "How you learn"**: the onboarding step and Settings section save to `profiles.study_profile` (existing jsonb), so they work without this. Without the table, reads return nothing, writes are dropped and the end-of-lesson rating is hidden. Apply alone (no `db push`). UNVERIFIED (never run against a database; RLS and checks proven in PGlite by `webapp/src/lib/learnerSignals.sql.test.ts`). After applying: finish a lesson, rate it, and check that a row lands with `kind = 'rating'`. A 404 on `GET /rest/v1/learner_signals` in the browser network log (audit 2026-11-29) is this table being unapplied; the client already treats it as "no signals", so it is noise until applied. Still UNVERIFIED. |
| `20261108020000_boardroom.sql` | **Not applied, READY** (written 2026-11-08, branch `daily-return`, not committed) | The Boardroom (`/boardroom`): 23 `boardroom_*` tables (the 20 workspace tables, the `boardroom_allowed_users` allowlist and two founder-request tables), all behind RLS, plus the `SECURITY DEFINER` functions every write goes through. Hardened 2026-11-08 after the validation audit: phase 1 (invite code unreadable by clients, founder-governance rules, server-side allowlist and limits, privileges granted from nothing) and phase 2 (server-built, sealed prompts; unique names; a real task lifecycle; message and tasks stored together; unanimous founder promotion; a complete, append-only audit log). Concurrency remediation (M7): `boardroom_save_document` updated with 7 parameters (`p_expected_version integer default null`), row-level locking `FOR NO KEY UPDATE`, deterministic error handling with SQLSTATE `40001` (serialization failure on version conflict) and SQLSTATE `P0002` (non-existent doc with version > 0), intact `$$` delimiters, and privilege alignment. Apply it alone from the SQL editor or `supabase db query -f` (never `db push`). Re-runnable. Checked in an in-process Postgres by the local PGlite test suite which now passes 234 tests across 14 test files (up from 222), with 0 failures (`boardroom.sql.test.ts` [116 checks], `boardroom.hardening.sql.test.ts` [47 tests], `boardroom.governance.sql.test.ts` [14], `boardroom.integrity.sql.test.ts` [41], plus frontend/API test files), not yet against Supabase itself. After applying: run `select count(*) from pg_policies where tablename like 'boardroom_%';` (expect 35), confirm `boardroom_messages` is in the `supabase_realtime` publication, run Supabase's security advisor, and **run the activation insert in the migration header (6.15 step 2) or nobody can create or join a workspace**. See 6.15. |
| `20261108010000_notebook_limit_revoke_execute.sql` | **Applied 2026-11-08** | Revokes EXECUTE on the trigger function `enforce_notebook_limit()` from `anon` and `authenticated`, which the security advisor flagged as callable over `/rest/v1/rpc` after the limit migration. Verified that day: `has_function_privilege` false for both. The trigger still fires (it doesn't depend on the caller's EXECUTE). |
| `20261108000000_deck_lesson_link.sql` | **Applied 2026-11-08** (column, index and guard verified that day: `material_id` exists, `decks_parent_owner_guard` still restrictive and carries the lesson clause) | Audit 2026-11-07 F-16 (branch `lesson-manage`): nullable `flashcard_decks.material_id` (FK to `materials`, `on delete set null`), a partial index, and `decks_parent_owner_guard` recreated with a clause that the linked lesson belongs to the same user. With it, new card sets record their lesson, the lesson's Cards tab lists them, and moving a lesson moves them. Safe in either order: until it's applied the webapp retries the deck insert without the column (`decksApi.add`) and skips the deck move, so nothing breaks, cards just stay unlinked. No backfill (old sets record no lesson). Apply on its own in the SQL editor (no `db push`, history drifted), then check: `select column_name from information_schema.columns where table_name='flashcard_decks' and column_name='material_id'`, and make a lesson with cards and confirm the deck row has `material_id`. UNVERIFIED. |
| `20261105000000_enforce_notebook_limit.sql` | **Applied 2026-11-08** (trigger `notebooks_enforce_limit` enabled, verified that day; merged in #165). Not yet seen refusing a real 4th notebook on a free account. | A `before insert` trigger on `notebooks` that refuses a student's own notebook past the plan allowance: free 3, Plus 10, Pro no limit (`QUOTAS.notebooks`; `tests/quota-parity.test.js` checks the numbers match). Internal rows (`system_key` set) are never counted or refused, and existing notebooks are untouched. Until it's applied, only the notebooks hub enforces the limit, so a hand-built request can still add more. On 2026-11-05 no free account had more than one notebook. Apply with `apply_migration` or the SQL editor; the revert is in the file's header. After applying, **UNVERIFIED**: a fourth notebook on a free account is refused with "Your plan keeps 3 notebooks…". |
| `20261028000000_class_misconception_map.sql` | **Not applied, BLOCKED on 6.11** | Classes for the class misconception map (PR from branch `class-map`): `classes`, `class_members` (RLS: a student sees only their own membership; the teacher never reads members), `join_class(code)`, and two owner-only aggregates. The map returns nothing until 5 students share and drops any belief fewer than 2 hold; it counts catalogue beliefs only, so no student text leaves an account. Harmless to apply early: the UI is behind the `classMap` flag, off in production, and without the migration the flagged screens just fail to load. Apply on its own (no `db push`), then turn the flag on only after 6.11. UNVERIFIED (never run against a database; reviewed by `migrations.test.ts` only). |
| `20261013000000_drop_legacy_leaderboard_overload.sql` | **Applied 2026-10-13** | Privacy: dropped the old `get_friends_leaderboard(tz)` overload, which ignored `leaderboard_opt_out` and returned opted-out friends' minutes and streaks when called with only `tz`. Verified that day: one overload left, `(tz, period)`, executable by `authenticated` only; the app's call and a `tz`-only call both answer 200 from it. |
| `20261010000000_question_bank_numeric.sql` | **Applied 2026-10-10** | `answer_type` / `numeric_answer` on the bank; 25 typed-in numeric CBSE Class 10 questions inserted (bank now 385). |
| `20261009030000_ai_item_cache.sql` | **Applied 2026-10-09** | Service-role-only cache of AI text for bank questions (keyed by a hash of the whole request); `ai_request_log.status` gains `cached`. Used by learnora-ai v69. |
| `20261009020000_question_bank_kind_and_distractors.sql` | **Applied 2026-10-09** | `kind` and `distractor_misconceptions` on the bank; then 132 CBSE Class 10 questions inserted (Learnora-written, `scripts/question-bank/cbse-source.mjs`). |
| `20261009010000_cbse_tiers.sql` | **Applied 2026-10-09** | Allows tiers `Standard` / `Basic` on `exams.syllabus_tier` and `question_bank.tier`, for the CBSE specs in `webapp/src/lib/syllabus/cbse.ts`. Widening only. |
| `20261009000000_ai_request_log_usage.sql` | **Applied 2026-10-09** | Token counts, status, and `refunded` (failed requests are kept and flagged instead of deleted). learnora-ai v68 and the usage meter filter `refunded = false`. |
| `20261006000000_question_verification_and_reports.sql` | Applied 2026-10-06 | Ahead of the PR #133 merge. Webapp tolerates it either way. |
| `20260901000000_add_diagram_artifact_type.sql` | **Applied 2026-10-06** | Found missing during cleanup: production still had the old check constraint, so saving a Notebook Studio diagram would fail with a 23514. Fixed. |
| `20260718000000_baseline_dashboard_tables.sql` | Not applied, by design | Reconstructed (not dumped) baseline for building a fresh database. Moved to `archive/migrations-unapplied/`. If you ever need a local/CI database from scratch, dump the real schema from production instead (see 6.3). |

Record-keeping: production records migrations by the time they were applied,
not the filename. If you want `supabase migration list` to match, run
`supabase migration repair` per file. Optional, cosmetic.

## 3. Edge functions (deployed versions read 2026-11-02)

| Function | Prod version | Waiting on |
|----------|--------------|------------|
| `learnora-ai` | **v81 (2026-11-02)**, deployed from `main` (`f8c6d37`) with `npx supabase@2.115.0 functions deploy learnora-ai --project-ref mlvgqwqiynpwpwzqufdf --use-api`. Production v80 was downloaded and diffed against `main` first: the only difference was the Learn allowance (`learn` in `AI_TOOL_QUOTAS`: free 3, Plus 12, Pro 30 lessons a day), so production now matches `main` exactly, including the streaming, free-tier-limit and Radox changes that earlier rows listed as unmerged. Smoke test 2026-11-02: unauthenticated POST returns 401, CORS preflight 200. Still **UNVERIFIED**, each needing a signed-in session: a Learn lesson logging `tool = 'learn'` in `ai_request_log`; a streamed tutor reply end to end; the free-plan limits on a real free account. Rollback: Edge Functions > learnora-ai > versions (v80). |
| `learnora-ai` (provider cooldowns) | **v82 (2026-11-02)**, deployed from branch `production-readiness` (`5d997d3`) with `npx supabase@2.115.0 functions deploy learnora-ai --project-ref mlvgqwqiynpwpwzqufdf --use-api`. **Merged to `main` 2026-11-04** (#160, `d1ef37b`), so `main` carries the deployed v82 code; the photo-fallback row below is the only `learnora-ai` change on `main` that production doesn't have. a provider that answers with a quota, rate-limit, out-of-credit, overload or empty-reply error is skipped for as long as its error asks (Groq's "try again in 29s", Gemini's `retryDelay`) or a default (15 min for quota/credit, 60 s rate limit, 30 s overload, 5 min empty reply), per Gemini model, instead of being retried on every request. A 413 (request too big) skips nothing. `ai_request_log.failed_providers` now records why each failed (`groq: 429`, `github-models: empty`). Cooldowns live in one function instance, so a cold start forgets them. Smoke test 2026-11-02: unauthenticated POST returns 401; one signed-in Learn request answered through the new code (`status = ok`, Gemini, 14 s). Not yet seen: a failure row carrying `id: reason`, which needs a real outage. Rollback: Edge Functions > learnora-ai > versions (v81). |
| `learnora-ai` (photo fallback to vision models) | **v83 (2026-11-08)**, deployed from `main` (`39d9579`, after #165 and #166) with `npx supabase@2.115.0 functions deploy learnora-ai --project-ref mlvgqwqiynpwpwzqufdf --use-api`, on the owner's go-ahead. Smoke test that day: unauthenticated POST 401, CORS preflight 200. Rollback: Edge Functions > learnora-ai > versions (v82). Merged to `main` 2026-11-04 (#162, `da3b53d`). The two vision model IDs were **not** re-checked against the providers before this deploy (no provider access from the deploying session). The owner chose not to deploy it yet (2026-11-04). A photo Gemini can't read (it was 503 on the last check) is tried on Groq `meta-llama/llama-4-scout-17b-16e-instruct`, then Mistral `pixtral-12b-2409`, before the "photo reading isn't available" refusal; both are already disclosed providers on the free tier, so no new secret or disclosure. The model IDs are overridable without a redeploy (`GROQ_VISION_MODEL`, `MISTRAL_VISION_MODEL`). The text chain's success path is now one shared `acceptReply` (same JSON salvage, safety screen and logging). Before deploying: confirm both model IDs still exist on those providers (vision models are renamed often). Deploy from `main`. After deploying, **UNVERIFIED**: a photo upload answered by `groq/…` or `mistral/…` in `ai_request_log` while Gemini is failing. Rollback: Edge Functions > learnora-ai > versions (v82). |
| `learnora-ai` (fair per-tool billing) | **v83 (2026-11-08)**, deployed from `main` (`39d9579`, after #165 and #166) with `npx supabase@2.115.0 functions deploy learnora-ai --project-ref mlvgqwqiynpwpwzqufdf --use-api`, on the owner's go-ahead. Smoke test that day: unauthenticated POST 401, CORS preflight 200. Rollback: Edge Functions > learnora-ai > versions (v82). A session key now groups calls into one unit only for the tools in `SESSION_CALL_CAPS` (`supabase/functions/_shared/sessionBilling.js`), each with its own cap: Study tools 16 (`AI_SESSION_CALL_CAP` still overrides these), Learn 30, in-session chat 8, Practice quiz batches 3, a note's parts and drawing 4. Flashcards, plan, image and Studio ignore the key. Past a cap, a call is billed on its own instead of refused. Before this, any tool honoured a key up to 16 calls, so the tutor chat opened inside a Study session gave a free student 16 messages per allowance unit. The app half (the tutor sends no session key; a note and its drawing share one key billed as `notes`; the usage meter counts sessions) is safe on the deployed v82 and needs no deploy order. **Deploying from `main` also ships the photo fallback above**, which the owner had held back; deploy both together or neither. After deploying, **UNVERIFIED**: a Study session's chat follow-ups past 8 logged with `session_key` null; a 3-part note logged as one key. Rollback: Edge Functions > learnora-ai > versions (v82). |
| `stripe-billing` | v21 | **A deploy from `main` once branch `csp-jitless` merges** (audit 2026-11-08): the return-URL guard accepted any `https://*.vercel.app`, which anyone can serve, so a checkout could hand a student to a phishing page from a genuine Stripe URL. Now exact origins only (`_shared/returnUrl.js`, `tests/return-url.test.js`), with the production alias first so the fallback lands on the live app. Not exploitable until Stripe is configured, but deploy before 4.1. Before deploying, if `ALLOWED_ORIGINS` is set on this function, check it includes `https://learnora-app.vercel.app`, or checkouts from production fall back to its first entry. Also needs Stripe secrets (4.1). UNVERIFIED. |
| `stripe-webhook` | v19 | Nothing known. Needs `STRIPE_WEBHOOK_SECRET` (4.1). |
| `delete-account` | v15 | Nothing. |
| `send-email-reminders` | v16 | **A mail provider secret (4.2); checked 2026-11-05: it still answers 500 "No email provider configured" every day, and `email_notification_log` is empty, so no reminder email has ever been sent.** Then **a deploy from `main` (2026-11-05)**: the daily review email leads with a due check-back on a re-taught mix-up (`misconceptions.retest_due_at`, wording in `_shared/reviewNudge.js`) and links to `/app/check-back/:id`, with due cards alongside; same `flashcards_due` kind and toggle, so no migration. After deploying, **UNVERIFIED**: an email naming the concept for a student with a due check-back. |
| `send-push-reminders` | v6 | **A deploy from `main` (2026-11-05)**: the daily review push leads with a due check-back ("Did your fix on … stick?") and opens `/app/check-back/:id`; same `flashcards_due` kind and toggle. Checked 2026-11-05: the cron job runs daily and answers `no subscriptions`, since no student had turned push on; the app now asks at the end of a first lesson and of a Study session. After deploying, **UNVERIFIED**: a push on a real subscribed device. Rollback: Edge Functions > send-push-reminders > versions (v6). |
| `web-research` | **v9 (2026-11-08)**, deployed from `main` (`39d9579`); smoke test that day: unauthenticated POST 401, CORS preflight 200. Rollback: versions (v8). | Deployed from #165: a search or page import that fails or is refused is marked `refunded` and stops counting against the daily web-research allowance (free 20, Plus 80, Pro 250); until then failed searches count. After deploying, **UNVERIFIED**: a failed import leaves a `refunded = true`, `status = failed_all` row with `tool = webResearch`. Rollback: Edge Functions > web-research > versions (v8). |

**Read-only production check, 2026-11-10** (SQL and the functions list; nothing
changed). Reminders are as the rows above say: the 2026-11-09 13:05 UTC run of
`send-email-reminders` (still v16) answered 500 "No email provider configured",
`email_notification_log` has 0 rows, and `send-push-reminders` (still v6)
answered 200 "no subscriptions" with 0 rows in `push_subscriptions`. Both cron
jobs are active and report "succeeded", which only means the request was sent,
not that mail went out. Five accounts have email preferences, all opted in.
The functions list showed newer versions than this table for `learnora-ai`
(v84), `web-research` (v10) and `delete-account` (v16); those rows are stale
and nobody has recorded what the newer versions contain. No account has an
`onboarding_trail` yet and none was created on or after 2026-11-05, so 6.13
has nothing to read. Detail: `docs/LEARNORA_EXECUTION_LEDGER.md`, Phase 3.

The 2026-10-06 review recorded each non-AI function two versions lower, but
none of them has been updated since September (the API's updated-at dates run
2026-09-02 to 09-28), so those numbers were stale rather than redeployed.

I have not diffed deployed source against `main` for the functions other than
`learnora-ai`. UNVERIFIED.

## 4. Secrets, API keys, accounts

None of these can be read by an agent. Run `supabase secrets list` and tick
what exists. Names only: never paste values anywhere.

### 4.0 Google and Apple sign-in

| Item | Status |
|------|--------|
| **Google OAuth client** in Google Cloud Console (OAuth consent screen, Web application client). Authorised redirect URI: the Supabase callback `https://<project-ref>.supabase.co/auth/v1/callback`. | VERIFIED 2026-11-03: live `/auth/v1/authorize?provider=google` redirects to Google with this client ID and the callback URI. |
| **Google provider enabled** in Supabase Auth → Providers → Google, with the client ID and secret from the step above. Add the app URL to Auth → URL Configuration → Redirect URLs. | Provider VERIFIED 2026-11-03 (live check). Redirect URLs UNVERIFIED. |
| **Turn the button on** for a build: set `VITE_GOOGLE_SIGNIN=true` in the hosting environment. Leave it unset until the two rows above are done, or the button will fail for everyone. **2026-10-25:** set to `true` on Vercel production, then set back to `false` the same day, because Supabase's auth settings show `google: false` (checked via the public `/auth/v1/settings`). **2026-11-03:** Supabase Google provider saved with the Client ID and secret (`/auth/v1/authorize?provider=google` now redirects to accounts.google.com). Vercel production set to `true` and redeployed as `dpl_5Xj7idSTQsprGKsnC4BYSCU5QnqA` from `main` @ `f8c6d37`. **VERIFIED 2026-11-03:** "Continue with Google" shows on `learnora-app.vercel.app/app/login` in a private window. The full sign-in round trip has not been tested. | VERIFIED (button) |

Apple sign-in (added 2026-10-23) uses the same code path and needs:

| Item | Status |
|------|--------|
| **Apple Developer Program** membership (paid). In Certificates, Identifiers & Profiles: an App ID with "Sign in with Apple", a **Services ID** (this is the client ID) with the domain and return URL set to the Supabase callback `https://<project-ref>.supabase.co/auth/v1/callback`, and a **Sign in with Apple key** (.p8). | UNVERIFIED |
| **Apple provider enabled** in Supabase Auth → Providers → Apple, with the Services ID and the secret generated from the .p8 key, Team ID and Key ID. The generated secret **expires every 6 months** and must be regenerated, or Apple sign-in stops working. | UNVERIFIED |
| **Turn the button on** for a build: set `VITE_APPLE_SIGNIN=true` in the hosting environment, only after the two rows above are done. | UNVERIFIED |

Code: `OAuthSignInButtons.tsx`, `FinishAccountView.tsx` (DOB and AI-consent
step for Google and Apple sign-ups, `lib/accountDetails.ts`), and the gate in
`OnboardingGate.tsx`. Google and Apple sign-ups must answer the date of birth
and consent before the app opens; email sign-ups already do at the form.

### 4.0a Auth emails (Supabase templates)

| Item | Status |
|------|--------|
| **Paste the auth email templates** into Supabase → Authentication → Email Templates: one file per template in `email-templates/`, subjects in `SUPABASE_SETUP.md` §2. Regenerate them with `node scripts/email-templates.mjs` after editing the script. Until pasted, Supabase sends its default plain emails. | UNVERIFIED |
| **Enable the notification emails** (password changed, email changed) under Authentication → Notifications if they are not already on. | UNVERIFIED |

### 4.1 Billing (Stripe)

| Item | Status |
|------|--------|
| `STRIPE_SECRET_KEY`, `STRIPE_PRICE_MONTHLY`, `STRIPE_PRICE_ANNUAL`, `STRIPE_WEBHOOK_SECRET` set | UNVERIFIED. Functions are deployed; whether live keys are set is unknown. See `STRIPE_SETUP.md`. |
| Webhook endpoint registered in the Stripe dashboard | UNVERIFIED |
| Live-mode vs test-mode decision before charging anyone | DECISION |

### 4.2 Email reminders

| Item | Status |
|------|--------|
| A provider secret: Gmail stopgap (`SMTP_USER` + `SMTP_PASS` app password, 400/day cap) **or** `RESEND_API_KEY` + `EMAIL_FROM` | **Still not set (checked 2026-11-05: the daily run returned 500 naming what was missing).** This is the one thing keeping review reminders from reaching students who don't install push. |
| `VITE_EMAIL_REMINDERS=true` in Vercel (Production and Preview) | **Set it only after the secret above works.** It makes the end-of-lesson reminder prompt offer "Email me"; left unset, the prompt offers push only, so it never promises an email that can't arrive. |
| Verify the sending domain in Resend | BLOCKED on the domain (5.1) |
| After Resend works: `supabase secrets unset SMTP_USER SMTP_PASS` | Later |

### 4.3 Push reminders

VAPID keys and `VITE_VAPID_PUBLIC_KEY` (Vercel Production + Preview) were set
as of 2026-09-24. Cron secret in Vault `reminders_cron_secret` must equal the
functions' `CRON_SECRET`. UNVERIFIED since then. The wording of lapsed-topic
pushes has not been reviewed.

### 4.4 AI providers (all UNVERIFIED; last live check 2026-09-24)

| Provider | Secret | Last known state |
|----------|--------|------------------|
| Groq | `GROQ_API_KEY` | Answering (~6 s). The only reliable one then. |
| Google Gemini | `GEMINI_API_KEY` | 503 overloaded that day. Also the **first-choice quiz checker** (`QUIZ_VERIFIER_MODEL` optional) and needed for photo/scan uploads and image generation. |
| Cerebras | `CEREBRAS_API_KEY` | 402, dead. Remove (1.4). |
| OpenAI | `OPENAI_API_KEY` | Out of credit |
| Anthropic | `CLAUDE_API_KEY` | Out of credit |
| Mistral | `MISTRAL_API_KEY` | 429. **Privacy text no longer names Mistral**; remove or disclose (see 6.1). |
| GitHub Models | | Empty replies, cause unknown |
| OpenRouter | `OPENROUTER_API_KEY` | Paid last resort |
| Radox AI | `RADOX_API_KEY` (optional `RADOX_MODEL`) | **BLOCKED on you.** Code added 2026-10-15: paid backup, before OpenAI, disclosed to students. **Set and live-checked 2026-10-15**: key lists models, `claude-sonnet-5` answers, `response_format` is honoured (JSON mode on, `learnora-ai` v74+). Still unverified: the function's own Radox route inside a real student request. Under-16s are excluded in code (`radoxPermittedForAge`), so the route stays closed for them. |

**Decision:** which providers you are willing to pay for. With Groq as the
only live provider, one outage means no AI at all.

Optional verification tuning (defaults are fine): `QUIZ_VERIFIER_MODEL`
(cheaper checker model), `QUIZ_VERIFY_USER_DAILY` (default 20),
`QUIZ_VERIFY_GLOBAL_DAILY` (default 2000).

### 4.5 Other keys

**6.9 (decided 2026-10-15): age and the Radox terms.** Learnora stays at 13+ for the product. Radox AI's terms say 16 or older, so the Radox route is closed to under-16s in code (`radoxPermittedForAge`), and an unreadable date of birth is closed too. Students aged 13–15 get the other providers only. Still open: whether a personal discounted plan may serve other users' requests at all, since Radox's terms prohibit reselling API access without a written agreement. Ask Radox before relying on it for every student.

**Oak import, as reviewed 2026-10-07** (run in review mode, nothing written): 1,050 questions, all `gcse-maths` (Year 10 and 11, foundation and higher). Four sampled answers hand-checked and correct. 692 contain LaTeX (`$$…$$`); no explanations. **There is no GCSE science from Oak**: the API's science programmes stop at Year 9, so the sciences stay on the 228 Learnora-written questions. Run it yourself, from `webapp/`:

```bash
OAK_API_KEY=… SUPABASE_URL=https://mlvgqwqiynpwpwzqufdf.supabase.co \n  SUPABASE_SERVICE_ROLE_KEY=… node scripts/question-bank/import-oak.mjs --apply
```

Re-running is safe (duplicates are skipped). To undo: `delete from question_bank where source = 'oak';`. Also add the OGL attribution line to the About or Terms page (see `docs/QUESTION_SOURCES.md`).

| Item | Status |
|------|--------|
| **Add `GROQ_API_KEY` as a GitHub repository secret** (Settings > Secrets and variables > Actions) so the weekly tutor evals run (`.github/workflows/tutor-evals.yml`, added 2026-10-09). Optional: `GEMINI_API_KEY` to run with `--provider gemini`. Locally: `GROQ_API_KEY=... node evals/run.mjs --provider groq`. | BLOCKED on you. The workflow skips cleanly until a key exists; the evals have **never run against a real model**, so the pass rate is unknown. |

## 5. Domain, hosting, accounts

| # | Item | Status |
|---|------|--------|
| 5.1 | **Purchase / connect the domain** | BLOCKED. You expected it around 2026-10-01 to 10-08; not confirmed. Needed for: Resend sender verification (4.2), real email `from`, and the static pages' canonical URLs/sitemap. |
| 5.2 | Point the domain at Vercel; add it in Vercel project settings; update Supabase Auth site URL and redirect URLs; update `sitemap.xml`, `robots.txt`, `llms.txt`, `openapi.json` if they hardcode the old host | Blocked on 5.1 |
| 5.3 | Supabase backups / PITR confirmed on for the production project | UNVERIFIED |

## 6. Decisions and sign-offs (not engineering)

| # | Item | Status |
|---|------|--------|
| 6.1 | **Privacy copy lists only Anthropic + Google**, but prompts can reach about 8 providers (see 4.4). Either trim the provider chain or update the policy. | DECISION, open since 2026-09-24 |
| 6.2 | Legal sign-off: provider text, retention, GDPR/COPPA (under-13/16 users, school use) | BLOCKED, not engineering |
| 6.3 | Dump the real production schema (`supabase db dump --schema public`) and replace the reconstructed baseline, so a fresh database can be built for local dev or CI. Only needed if you want that. | DECISION |
| 6.4 | Human review of the question bank (now incl. 132 CBSE Class 10 questions) and the 59-item misconception catalogue (14 added for CBSE, 2026-10-09) by a teacher, ideally one who teaches CBSE for those. Question reports land in `question_review_log` / `question_reports`; hand-run queries are in `supabase/queries/question_review.sql`. Nobody is reviewing them yet. | BLOCKED, needs a person |
| 6.5 | Peer benchmarking (plan item 2.6) needs a privacy review before any build | DECISION |
| 6.7 | **The quiz checker can be the model that wrote the quiz.** `secondaryCall` (learnora-ai) tries Gemini, then the first keyed provider in the chain, which today is Groq, the same model that usually generates. Smoke test 2026-10-13: all 6 questions `verified`, `by: groq`, written by Groq. Excluding the generator makes the check independent, but the next keyed provider (GitHub Models) returns empty replies and only one fallback is tried, so most checks would fail: seeded subjects would fall back to bank questions, others would show "unverified". Options: accept self-checks; exclude the generator and let OpenRouter (paid) check; or fix Gemini (503) as the checker. | DECISION |
| 6.8 | **Integrations that need your accounts** (asked for 2026-10-15): **Google Drive import is built** (2026-10-20, "Google Drive" button on the Upload tab; Picker + `drive.file` scope, browser-only, no secret used). To turn it on in production: set `VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_API_KEY` and `VITE_GOOGLE_APP_ID` (the Google Cloud project number) in Vercel and redeploy; confirm the production origin is an Authorized JavaScript origin on the OAuth client, the API key's referrer restriction allows it, and publish the consent screen from Testing so non-test users can sign in. The OAuth client secret was pasted in chat on 2026-10-20: rotate it, and note nothing reads it yet. UNVERIFIED. Still not built: Classroom import and two-way Google Calendar sync (need Google verification for those scopes); Canvas needs a developer key per school. Live notes *during* a lecture need a streaming speech-to-text provider (key + new edge function). Until then: share-to-Learnora, the capture bar's record-then-notes, and the plan's existing `.ics` export cover these without any setup. | DECISION |
| 6.11 | **Class misconception map privacy review** (built 2026-10-28, flagged off). Before any school or student uses it: is aggregate sharing with a teacher OK for under-16s without a parent's consent (UK Children's Code, GDPR-K, COPPA for anyone under 13)? Are the thresholds right (5 students sharing, beliefs held by 2+)? Does the privacy policy need a section on classes? Who can create a class (anyone, today)? Join codes are 8 characters with no rate limit on guessing. | DECISION |
| 6.12 | **Teacher review of the confusion-pair content** (shipped 2026-10-27, PR #155): 12 pairs, 72 short statements in `webapp/src/lib/confusionPairData.ts`, each meant to be true of one side and false of the other, plus the 7 habit names and moves in `webapp/src/lib/errorHabits.ts` (PR #156). Written by an agent, not a teacher. | DECISION |
| 6.13 | **Read the first-run drop-off once about 10 new accounts have reached `/welcome`** (tracking added 2026-11-05 on branch `daily-return`). Why: on 2026-11-05, 3 of the 9 confirmed accounts since the board-first first run (2026-10-13) had signed in and left `/welcome` without finishing or skipping, and 0 placement answers had ever been recorded. Each screen of the first run now writes `user_metadata.onboarding_trail` (`steps` = first time each screen was reached, `last`, `board`, `exit`). No migration needed. It collects nothing until the branch is merged and deployed to production. Read it with: `select created_at::date, raw_user_meta_data->'onboarding_trail'->>'last' as last_step, raw_user_meta_data->'onboarding_trail'->>'board' as board, raw_user_meta_data->'onboarding_trail'->>'exit' as exit from auth.users where raw_user_meta_data ? 'onboarding_trail' order by created_at;`. A row with no `exit` is a student who left on `last_step`. Then decide which screen to fix first. | UNVERIFIED (works in tests and the dev harness; not deployed) |
| 6.14 | **Cookie banner and crash-report consent** (added 2026-11-07, branch `daily-return`, not committed). The app now asks once ("Essential only" / "Accept all") and stores the answer in a first-party cookie, `learnora_cookie_consent`, for 180 days. Sentry crash reports start only after "Accept all"; with "Essential only" none are sent, so if `VITE_SENTRY_DSN` is set in production, expect fewer reports than before. Sign-in storage and settings stay on without asking, as they are needed for the app to work. The onboarding trail (6.13) is first-party and on the account, and is not gated. Privacy page section 6 and `privacy.html` were updated to match. Confirm the wording, the 180 days, and that leaving the onboarding trail ungated is acceptable, as part of 6.2. | DECISION |
| 6.15 | **The Boardroom: turn it on** (built 2026-11-08, branch `daily-return`, not committed). Order: (1) apply `20261108020000_boardroom.sql` (section 2); (1b) **allowlist the founders** in the SQL editor, as the project owner: the migration header has the exact `insert into public.boardroom_allowed_users … select id from auth.users where lower(email) in (...)` statement; it needs only the two founders' sign-in emails (Karthik's and Nirav's; not yet supplied, so this has not been run) and is the only thing that lets an account create or join a workspace; taking a row out of that table cuts the account off at once; (2) in each founder's browser run `localStorage.setItem("learnora:flag:boardroom","true")` (it is off for everyone else, deliberately: the screen is for the founders, not students) and open `/app/boardroom`; (3) one founder creates the workspace and shares the invite code from Settings, the other joins and is promoted to founder; (4) press "Add starter documents from the repo" in Knowledge base and read them, since they were written by an agent from the repo; (5) each founder checks their two AI profiles in AI Council. Remediation note: M6 performance remediation (scoped query invalidation and on-demand document loading) and M7 concurrency remediation (optimistic document version locking) have been implemented and verified locally. No secret, API key or new function is needed: Learnora never calls Claude or ChatGPT. Open decisions: whether to add a Boardroom link anywhere; the founder-removal rule in 6.16; the 3-workspace and 8-member caps in `boardroom_create_workspace` / `boardroom_join_workspace`. Not verified: any of this against production, Realtime delivery between two real accounts, and PDF import in a real browser. | DECISION / UNVERIFIED |
| 6.16 | **Boardroom founder governance (decided 2026-11-08, implemented, tests pass; not applied).** A founder may step down (the screen asks to confirm); no one can be removed against their will; a member becomes a founder only when EVERY active founder approves (one founder alone is unanimous, which is how a new workspace gets its second); a decision is final only with at least two active founders, otherwise the workspace is "governance restricted" and decisions wait. An *active* founder is one whose account is still on the allowlist. **Identity limit, not solved:** founders are counted as accounts, not people, so one person holding two allowlisted accounts could be two founders; the allowlist (6.15 step 1b), which only you edit, is the control. **Still needs your answer:** (a) whether a cancelled task may ever be retried (now: no, ask again); (b) whether the two-founder minimum should become a setting; (c) whether the candidate for founder should also have to accept; (d) how to handle a founder who disappears without deleting their account (today: take them off the allowlist, which makes them inactive). | DECISION |
| 6.17 | **Founders Slack 2.0 ("Slack 2.0 just personal")** (built 2026-11-09, branch `daily-return`, not committed). Standalone workspace at `/app/slack` completely gated by `FounderGate` (`founderAuth.ts`) to Karthik and Nirav only, isolated outside student app shell and onboarding. Full Slack/Discord replica with 68px workspace rail, 240px channel/DM sidebar, message feed with reactions/composer, collapsible thread side-drawer, and dark/light themes. Includes reactive in-channel AI co-founders (`@K AI` strategic advisor, `@N AI` operations/risk advisor) driven by multi-provider automatic fallback rotation (Gemini 2.5 Flash -> Groq `openai/gpt-oss-120b` -> OpenRouter). Tested with 153/153 tests passing. **Waiting on:** (1) Nirav's real Supabase sign-in email to add to `DEFAULT_FOUNDER_EMAILS` (currently defaulted to `nirav@learnora.dev`); (2) Nirav's personal API keys when provided to add to `aiRotationEngine.ts`. | DECISION |
| 6.6 | Exam boards beyond the current set (AP/SAT, other GCSE science boards); past papers can only be linked, not hosted (AQA refuses apps) | DECISION |

## 7. Known gaps in what shipped (code, not waiting on you)

- Verification ran against a live model on 2026-10-13 (see Done), but the
  checker was the generating model (6.7). The hint ladder has still only run
  under tests and fixtures.
- Seeded-subject quizzes fall back to the practice bank when every generated
  question is rejected. If a seeded subject has a thin bank, students see
  fewer questions rather than unverified ones.
- Report thresholds (3 reporters for bank, 1 for generated) are guesses; revisit
  after real reports exist.
- **Lecture recording (capture bar, 2026-10-15) has not run against a real
  model.** Only Gemini reads audio (4.4), and it was 503 on the last check.
  Chrome records WebM/Opus, which Gemini does not list as a supported audio
  type; Firefox (Ogg) and Safari (MP4) record formats it does list. Smoke
  test after merge: record 30 s in Chrome on the deployed app and confirm
  notes come back; if WebM is refused, convert to WAV/Ogg in the browser.
- **Share to Learnora** (manifest `share_target`, `public/sw.js`) only shows
  once the app is installed to a phone's home screen, and has not been tried
  on a device. Android Chrome supports it; iOS Safari does not.

## Done

| Date | What |
|------|------|
| 2026-11-02 | `learnora-ai` v81 deployed from `main`: Learn now has its own daily allowance instead of drawing on `chat`. Production v80 was diffed against `main` beforehand; only the quota lines differed. |
| 2026-11-02 | Confirmed on `main` and in production by the v80 diff: the free-tier provider limits and streaming (deployed 2026-10-19 as v77 to v80, merged in PR #153), the Radox backup and its under-16 gate (v73, `radox-provider`), and TeX in quiz strings (PR #149). Their "not merged to `main`" notes are closed. |
| 2026-10-13 | AI smoke test (was row 1.3), as learnoratesting@gmail.com: a GCSE Biology practice quiz came from Groq `openai/gpt-oss-120b` in 34 s, 6,092 in / 4,456 out tokens (the checker's tokens are counted in the quiz row; the `verify` row is only the daily-cap counter, with no provider or tokens). 6 of 6 questions `verified` (see 6.7), nothing rejected in `question_review_log`. |
| 2026-10-13 | `CEREBRAS_API_KEY` (was row 1.4): already absent from `supabase secrets list`; no code references it. |
| 2026-10-13 | PR #138 merged (numeric marking, Practice hints, Mock Exam numeric questions, retest/flashcard key leaks); applied `drop_legacy_leaderboard_overload` |
| 2026-10-10 | Oak import applied: 1,050 GCSE Maths questions (OGL v3.0), bank now 1,435; OGL credit added to Terms §6 |
| 2026-10-10 | PR #134 (`learning-engine`) merged; Vercel production deploy succeeded; `learnora-ai` v70 deployed from `main`. CI (`tests` workflow) green. |
| 2026-10-10 | Applied `question_bank_numeric`; inserted 25 numeric CBSE questions (bank 385) |
| 2026-10-09 | PR #133 confirmed merged; deployed `learnora-ai` v67 (verification build), then v68 (token/outage logging); applied `ai_request_log_usage` |
| 2026-10-09 | Applied `ai_item_cache`; deployed `learnora-ai` v69 |
| 2026-10-09 | Applied `question_bank_kind_and_distractors`; inserted 132 CBSE Class 10 bank questions (bank now 360) |
| 2026-10-09 | Applied `cbse_tiers` (CBSE Class 9/10 Science and Maths added to the syllabus catalogue) |
| 2026-10-06 | Applied `add_diagram_artifact_type` (constraint was missing in production) |
| 2026-10-06 | Applied `question_verification_and_reports` |
| 2026-10-06 | Applied `drop_duplicate_ai_request_log_index`, `mistake_loop`, `study_profile_any_board` |
| 2026-10-02 | Applied A1-A3, B1a/b, B2a, C1-C3; deployed `learnora-ai` v65-66; question bank seeded (228) |
| 2026-10-07 | Oak API key obtained; importer reviewed (maths only) |
| 2026-10-06 | Cleanup: stale docs, SQL, screenshots, design handoff and the unapplied baseline moved to `archive/` |
