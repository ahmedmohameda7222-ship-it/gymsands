# Plaivra — workout-plan creation and dynamic training phases

Status: **implemented and locally verified; draft review candidate, not approved for production**.
Repository: `ahmedmohameda7222-ship-it/gymsands`.
Base: `28fcbdeffd12f07e43285305675067228ee78e6c` (main, PR #194).
Feature branch: `fix/phased-workout-program`.

## Confirmed root cause

The MCP input preserved the Boolean `activate: false`. It was not converted to true by the serializer. The plan executor compared each explicitly provided weekday with a capitalized internal English weekday list. Lowercase names such as `monday` were therefore classified as invalid. The invalid-weekday clause ran even for inactive drafts and reused an error message written for active plans. It was emitted before the database RPC.
The fix normalizes case and surrounding whitespace at the input boundary, rejects explicit blank/invalid days and duplicates after normalization, and sends canonical title-case values to the database. An inactive legacy draft may omit a weekday; a phased day always requires one. The original four-day request works with either activation flag.

## Design and implementation

- Macro training phases are a distinct relational schedule, not the existing intra-session V2 activity-block concept and not free-text coaching notes.
- Phase definitions have their own ordinal, week count, actual start date, session duration range, RIR target, independent weekdays, training-day duration, structured activities, and explicit recovery gate. Each activity retains its verified library identity, type, sets/reps/rest, optional duration and target intensity.
- Atomic creation uses a stable request key. Reusing the same key with the same payload replays the original response; changed payload with the same key is rejected. Catalog resolution happens before persistence. Owner and current-version checks protect transitions and edits. Pending phases are not scheduled or startable.
- Activation uses the existing plan RPC dispatch. Approval schedules the indicated later phase; postponement shifts future dates without modifying performed history. Editing an unstarted phase may change its duration and weekly frequency, updating later unstarted schedules; started/terminal history cannot be rewritten. Duplicate creates an inactive copy with fresh phase/day identities and pending recovery gates.
- Web editor and details use existing components, provide individual phase templates, display actual schedule counts, and expose explicit confirmation for recovery progression. Train, Today, weekly muscle load and automatic training/rest nutrition classification resolve the current applicable phase rather than flattening every weekday across the full program.
- Actual workout snapshot preserves provider exercise identity, mapped muscle authority, timed duration, activity type, and planned RIR. Timed activity performance uses the existing structured duration metric, not invented reps/weight. Manual duration completion works alongside normal strength logging; unsupported distance, rounds or unknown execution contracts remain fail-closed.
- No personal workout plan, user record, production migration, production deployment, or main-branch change was made.

## Migration

`supabase/migrations/20261224150700_workout_program_phases.sql` is forward-only. It adds macro phase ownership, scheduled occurrence keys, activity prescriptions, RLS/actor-scoped atomic RPCs and an internal idempotency relation. Existing activation, duplicate, save, session start and freeze authorities are extended at their actual source. Historical migration files are unchanged.

The migration ledger explicitly classifies this as **pending**, release readiness false. Applying it to Production is a separate user-approved release step; do not replay already applied migrations.

## MCP contract

Catalog version `2026-12-3`, 36 public tools:

- `create_custom_workout_plan`: choose legacy `days` or structured `phases`. Each phase owns its schedule and exercise blocks. Returns phase count, potential planned sessions, currently materialized sessions, pending phase count, canonical-identity/heatmap coverage.
- `get_workout_plan_by_id`: phase identity, state, actual start dates and scheduled/completed/skipped counts; day/exercise phase binding; bounded pagination; scheduled occurrence IDs for starting workouts.
- `transition_workout_program_phase`: requires workout-write permission, plan/phase IDs, action, explicit local date, current plan version, stable idempotency key and explicit recovery confirmation. Approval and postponement are not inferred from fitness profile or medical constraints.
- `start_workout`: phased workouts require a real approved scheduled occurrence. Legacy day-start remains supported.
- `log_exercise_sets` and `complete_workout`: explicit performed duration is persisted through the existing structured metric authority. The timed log response verifies actual persisted values.

## Verification

| Check | Result |
| --- | --- |
| Original weekday regression, active and inactive | Passed (focused regression tests) |
| Focused candidate suite (MCP, phase model, actual React editor, active workout, Today, nutrition training/rest, export) | 370/370 passed, 48 files |
| Full local unit run | 3,477 passed, 11 failed, 3 skipped; 1 suite collection failure |
| Exact original main baseline, same environment | 3,457 passed, 11 failed, 3 skipped; same failing suite collection |
| SQL phase fixture, PGlite engine | 17/17 passed |
| SQL phase fixture, native PostgreSQL 15.20 | 17/17 passed |
| Native PostgreSQL 17 workout-chain replay | 100 original chronological migrations; 4 later workout/MCP forward migrations including the new migration; actual session freeze and reviewed heatmap identity, real timed/strength metrics, completed history preserved, and 30 actual occurrences after approval passed |
| TypeScript | Passed |
| ESLint, touched source | No errors; existing Active Workout hook dependency warning |
| Local Next.js production-mode QA build (mock auth; not deployed) | Compiled, typechecked, runtime asset verification passed |
| Real Chromium, 390 px, synthetic QA data | Actual phase builder, two independent phases, recovery checkbox, catalog selection and no horizontal overflow passed |
| React component integration | Actual editor submits the exact 8-week, 30-session inactive draft with correct weekdays/recovery gate; phase edit passes current version; held phase shows actual status and confirmation gate |

The eight-week synthetic example generates six sessions during the first two weeks. The second phase creates 24 additional sessions only after approval. Repeated idempotent creation produces one plan. Postponement, duration change, authorized edit, and duplicate were exercised. An actual native PostgreSQL session includes a frozen timed activity and a strength activity, records performed duration as 52 seconds and strength repetitions/weight, then completes. Approving phase two creates 24 further occurrences; the performed session row remains unchanged.

## Remaining verification/release gates

1. The full unit suite is **not globally green**. The identical eleven failures and one collection failure were reproduced on the original main snapshot. Historical Food/Catalog Git-ancestry checks cannot read old commits in the shallow local checkout; a separate existing Nutrition Recipe-to-Saved-Meal handoff fixture fails on both trees. No historical test assertions were weakened; ledger assertions were updated to expect the explicitly named one new pending migration, preserving exact applied identities.
2. The production-style chronological Supabase replay is not complete. Local PostgreSQL 17 replay reaches the existing Nutrition `pg_cron` requirement after 100 actual migration files; that extension is unavailable in the disposable engine. The four later workout/MCP migrations and real workout session lifecycle were independently exercised against the replayed workout schema. Supabase service auth/storage schemas were minimal local test substitutes. This is not a full Supabase platform replay.
3. No live ChatGPT app registration/connector refresh and no authenticated Production smoke test have been performed on the new schema/catalog. Verify discovery, closed MCP response schemas, recovery gates and phase UI in a safe preview/staging environment after approved database migration. Do not use the real personal account as a synthetic test.
4. Production application and compatibility promotion require explicit owner approval after the outstanding release gates. No merge is authorized by this report.

## Reproduction

Use the repository's existing Node dependencies.

- `npm run typecheck`
- `npm run test:unit`
- `PGLITE_MODULE=/path/to/pglite/index.js node scripts/verification/workout-program-phases.pg.mjs supabase/migrations/20261224150700_workout_program_phases.sql`
- `EMBEDDED_POSTGRES_MODULE=/path/to/embedded-postgres/dist/index.js node scripts/verification/workout-program-phases-real-replay.mjs` (disposable native PostgreSQL 17, never remote)
- `NEXT_PUBLIC_USE_MOCK_AUTH=true NEXT_PUBLIC_PLAIVRA_PRODUCTION_QA=true npm run build` then `npm run start -- --hostname 127.0.0.1 --port 3037`
- `node scripts/verification/workout-program-phases-browser.mjs` (local Playwright Chromium; optional CHROMIUM_MODULE for a compatible local binary).

## Modified files

The local candidate's exact file list follows. This report and the three verification harnesses are included; no generated screenshots, private account data or test database files are committed.
- `app/(private)/my-workout/plans/[planId]/edit/page.tsx`
- `app/(private)/my-workout/plans/builder/page.tsx`
- `app/api/workouts/program-phases/route.ts`
- `components/workouts/active-workout/active-workout-core-session-implementation.tsx`
- `components/workouts/active-workout/active-workout-execution-capability.test.ts`
- `components/workouts/active-workout/active-workout-execution-capability.ts`
- `components/workouts/active-workout/active-workout-execution-shell.tsx`
- `components/workouts/active-workout/active-workout-review-bridge.tsx`
- `components/workouts/active-workout/active-workout-runtime-model-core.ts`
- `components/workouts/active-workout/active-workout-runtime-model.test.ts`
- `components/workouts/active-workout/active-workout-runtime-model.ts`
- `components/workouts/my-workout-plans.tsx`
- `components/workouts/phased-workout-program.test.tsx`
- `components/workouts/phased-workout-program.tsx`
- `components/workouts/todays-workout.tsx`
- `components/workouts/train-muscle-load-overview.tsx`
- `components/workouts/workout-plan-detail.tsx`
- `components/workouts/workout-plan-weekly-muscle-load.tsx`
- `docs/architecture/migration-ledger-reconciliation.md`
- `docs/chatgpt-app/public-tool-catalog.json`
- `docs/execution/workout-program-phases-report.md`
- `lib/mcp/daily-checkin-retirement.test.ts`
- `lib/mcp/public-tool-handler-coverage.test.ts`
- `lib/mcp/public-tool-output-contracts.test.ts`
- `lib/mcp/safety.test.ts`
- `lib/mcp/server.ts`
- `lib/mcp/tool-executor-implementation.ts`
- `lib/mcp/tools.ts`
- `lib/mcp/workout-catalog.ts`
- `lib/mcp/workout-plan-catalog-linkage.test.ts`
- `lib/mcp/workout-plan-library-v2.test.ts`
- `lib/privacy/data-export-legacy.ts`
- `lib/product/active-workout-pr144-correction-authority.test.ts`
- `lib/product/food-catalog-generation-authority-migration.test.ts`
- `lib/product/food-catalog-governance-plan6-database.test.ts`
- `lib/product/food-catalog-ingestion-v2-authority-migration.test.ts`
- `lib/product/food-catalog-plan7-owner-reconciliation-expand.test.ts`
- `lib/product/food-catalog-plan7-production-alignment.test.ts`
- `lib/product/nullable-meal-plan-snapshot-migration.test.ts`
- `lib/product/train-finalization-ui.test.ts`
- `lib/workouts/active-session-store/store-core.ts`
- `lib/workouts/active-session-sync/set-drafts.ts`
- `lib/workouts/program-phases.test.ts`
- `lib/workouts/program-phases.ts`
- `lib/workouts/weekday.ts`
- `scripts/verification/workout-program-phases-browser.mjs`
- `scripts/verification/workout-program-phases-real-replay.mjs`
- `scripts/verification/workout-program-phases.pg.mjs`
- `services/dashboard/today-projection-server.ts`
- `services/database/dashboard-today-sources.ts`
- `services/database/workout-performance.ts`
- `services/database/workout-plan-loader.ts`
- `services/database/workout-plans.ts`
- `services/database/workout-sessions-legacy-implementation.ts`
- `services/nutrition/active-target.ts`
- `services/workouts/program-phases/client.ts`
- `services/workouts/program-phases/server.ts`
- `supabase/migration-ledger.json`
- `supabase/migrations/20261224150700_workout_program_phases.sql`
- `types/database-legacy.ts`

## Production migration reconciliation (2026-12-24)

The preceding report describes the original draft handoff. The owner subsequently authorized migration application and a squash merge. differs; exact repository Git blob dada425d547af87f294a8eb6208f9e5b2247b124 applied once to owner-authorized Plaivra Main Production as generated identity 20261224161200_workout_program_phases. Preflight six existing workout functions matched the released repository logic, schema columns were absent, and the previous physical migration count was 136. Native PostgreSQL 15 fixture 17/17 and PostgreSQL 17 workout-chain/session verification passed locally. Live readback: all 17 new/replaced function bodies exactly match the migration; public RPCs restricted to authenticated/service_role, private functions inaccessible to those roles, phase table RLS enabled. Plans/days/exercises/scheduled/workouts/snapshots counts unchanged (3/5/8/24/2/2); no phase or actual account plan created. Physical history now 137; exact-file count remains 63; compatibility marker 20260724232734 unchanged. Applied prior to app merge. Do not replay.
The full unrelated Supabase cron replay and pre-existing baseline unit failures remain documented; migration application itself was verified live.
