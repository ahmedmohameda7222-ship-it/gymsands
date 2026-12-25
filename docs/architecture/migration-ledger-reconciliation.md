# Production migration ledger reconciliation

**Project:** `bkwezjxvapaeasfvlhvv`
**Current reconciliation date:** 2026-10-08
**Machine authority:** `supabase/migration-ledger.json`
**Status:** Production migration history includes all five reviewed Plan 7 expansion/portability migrations as generated aliases; migration history is reconciled

This document is the human-readable current migration authority. Exhaustive immutable repository-to-Production identity mappings live in `supabase/migration-ledger.json`; immutable SQL lives under `supabase/migrations/`; executable verification lives under `supabase/verification/`.

Historical PR descriptions, completed implementation reports, and old audit snapshots are evidence only. They do not override the current state below.

## Current state

Fresh Plaivra Production read-only inspection on 2026-10-08 established:

- Physical Production migration records: **128**
- Exact repository-name applications tracked as `state = applied`: **63**
- Latest physical Production record: `20261008022805_food_catalog_plan7_owner_reconciliation_expand`
- Original Plan 6 Production identity: `20260909081402_food_catalog_governance_control_plane`
- Forward exactness-correction Production identity: `20260910071241_food_catalog_governance_gtin_lock_exactness`
- Released compatibility marker: `20260724232734`
- Schema compatibility: `2`
- `food_items`, Food source/ingestion/generation/search populations remain **0**
- `current_generation_id = NULL` and `pointer_revision = 0`
- `food_personal_corrections = 0`, `user_food_favorites = 1`, and `food_favorites = 0`
- Plan 6 Personal Override pointers/revisions remain **0**
- Activity Catalog Production remains isolated from the Main Plaivra migration ledger

The current repository/machine-ledger state records:

- `20260908100000_food_catalog_governance_control_plane.sql`: `applied_version_alias` → `20260909081402_food_catalog_governance_control_plane`
- `20260909083000_food_catalog_governance_gtin_lock_exactness.sql`: `applied_version_alias` → `20260910071241_food_catalog_governance_gtin_lock_exactness`
- `20260915170011_food_catalog_governance_outbox_reconciliation_gate.sql`: `applied_version_alias` → `20261008014113_food_catalog_governance_outbox_reconciliation_gate`
- `20260915170012_food_catalog_owner_correction_export.sql`: `applied_version_alias` → `20261008014144_food_catalog_owner_correction_export`
- `20260917023000_food_catalog_ingestion_restore_reactivation_gate.sql`: `applied_version_alias` → `20261008014204_food_catalog_ingestion_restore_reactivation_gate`
- `20260919034630_food_catalog_owner_override_read_authority.sql`: `applied_version_alias` → `20261008014223_food_catalog_owner_override_read_authority`
- `20260924051500_food_catalog_plan7_owner_reconciliation_expand.sql`: `applied_version_alias` → `20261008022805_food_catalog_plan7_owner_reconciliation_expand`
- `pendingCount = 0`
- `schemaVerifiedUntrackedCount = 0`
- `unresolvedCount = 0`
- `historyRepair.state = reconciled`
- physical Production migration records: **128**
- migration-ledger `release_ready = true`

The machine-ledger `productionMigrationCount` counts exact `state = applied` entries; it therefore remains 63 and is not the total number of physical Supabase migration-history records. Generated Production identities remain represented separately as `applied_version_alias`; the physical Production migration-history record count is now **128** and the latest physical head is `20261008022805_food_catalog_plan7_owner_reconciliation_expand`. Applied migrations must not be replayed. No repository migrations remain pending or unresolved: `historyRepair.state = reconciled`, `pendingCount = 0`, `unresolvedCount = 0`, and `schemaAppliedUntrackedCount = 0`; migration-ledger `release_ready = true`. The released compatibility marker remains `20260724232734`; no marker promotion, retirement migration, Food population, generation promotion, Production redeployment, or Activity Catalog mutation was performed by this alignment.

## Food Catalog Plan 6 governance control plane — Production exactness reconciled 2026-09-10

Repository migration `20260908100000_food_catalog_governance_control_plane.sql` was merged and applied exactly once to Plaivra Production as generated physical identity `20260909081402_food_catalog_governance_control_plane`. Immediate read-back proved expected Plan 6 governance authority while canonical Food/source/ingestion/generation/search data remained unpopulated and the current-generation pointer remained `NULL / 0`.

Post-apply exactness inspection then found one connector-transfer divergence in the UPDATE branch of `private.food_catalog_serialize_gtin_write()`: Production used `perform 1 from public.food_items where id=v_food for update;` where the reviewed repository migration calls `perform private.food_catalog_lock_food_authority(v_food);`. That applied migration remains immutable and was never replayed or rewritten.

PR #174 merged the forward-only repository correction `20260909083000_food_catalog_governance_gtin_lock_exactness.sql` at merged main commit `c911cfde91ea50814c71072f52bf2f4808401881`. Under explicit Planner authorization, that exact correction was applied once to Plaivra Production as generated physical identity `20260910071241_food_catalog_governance_gtin_lock_exactness`. Fresh read-back proved the UPDATE Food loop now executes `perform private.food_catalog_lock_food_authority(v_food);` before GTIN authority locks.

Post-apply safety read-back proved Food/source/ingestion/generation/search populations remain zero, `current_generation_id = NULL`, `pointer_revision = 0`, schema compatibility remains `2`, and compatibility marker remains `20260724232734`. No Food population, provider ingestion, activation, verification approval, Catalog Generation creation/promotion, current-pointer movement, SearchDocument population, compatibility promotion, deployment, or Activity Catalog mutation occurred.

Repository reconciliation therefore resolves the historical Plan 6 drift and pending correction into two immutable `applied_version_alias` mappings. The historical divergence remains documented as causal evidence. Neither migration may be replayed.

## Food Catalog Plan 5 serving-semantics correction — Production application 2026-09-07

Planner final QA/QC on PR #171 found a serving-authority correctness defect in the already-applied Plan 5 SearchDocument rebuild. The approved forward-only correction is:

`20260907165500_food_catalog_search_serving_semantics_correction.sql`

Frozen Git blob:

`fd51c88a1326cc83d4532ac60a6e89650847f894`

After PR #171 was merged at `main@94553f79dbafb41a059f6ac07bcc2a48e9418414`, read-only preflight confirmed that Production still ended at `20260906200129_food_catalog_search_projection_v2`, the correction had not been applied, SearchDocuments were empty, Food/source/ingestion/generation data were unpopulated, and the current-generation pointer remained `NULL/0`. Under standing migration authority, the exact frozen correction was then applied once through the tracked Supabase migration mechanism. Supabase generated physical identity:

`20260907215257_food_catalog_search_serving_semantics_correction`

Immediate read-back proved:

- global SearchDocument `serving_label` is nullable;
- `public.rebuild_food_catalog_search_projection_v2(uuid,text,text)` remains the public rebuild boundary and is executable by `service_role` but not `authenticated` or `anon`;
- the internal legacy rebuild exists only under `private` and is not executable by `service_role`, `authenticated`, or `anon`;
- `food_catalog_search_documents = 0`;
- `food_items = 0`;
- `food_source_records = 0`;
- `food_ingestion_batches = 0`;
- `food_ingestion_runs = 0`;
- `food_catalog_generations = 0`;
- `food_catalog_generation_foods = 0`;
- `current_generation_id = NULL` and `pointer_revision = 0`;
- the released compatibility marker remains `20260724232734`.

The correction preserves nullable nutrition, keeps nutrition normalization basis separate from serving-display authority, does not choose an arbitrary serving option, and leaves Plan 3 generation authority and Plan 5 derived-search authority intact. No Food population, provider ingestion, activation, generation creation/promotion, current-pointer movement, deployment, compatibility-marker promotion, or Activity Catalog mutation occurred. Do not replay either Plan 5 migration.

## Food Catalog Plan 5 Search Projection V2 — Production application 2026-09-06

The forward-only repository migration:

`20260906183000_food_catalog_search_projection_v2.sql`

was frozen at Git blob:

`7be00af5e347ca8d58abcac74cf4c816761a0745`

Before Production application, exact-head PR Quality run `34056018392` passed on implementation/reconciliation precursor head `49e164103f9aa339107c63daabc71f74840ea03e`, including core, build, database replay/lint/verification/integration, CI contracts, rendered UI/i18n, integrity, and required-summary. Both exact-head Exercise runtime QA workflows also passed.

Read-only Production preflight then proved:

- the target was Plaivra Production `bkwezjxvapaeasfvlhvv`;
- the physical migration head remained `20260906131808_food_catalog_ingestion_v2_authority`;
- no Plan 5 migration identity existed;
- `food_catalog_search_documents` and `food_catalog_search_nutrition_policies` did not exist;
- the Plan 5 rebuild/search RPCs did not exist;
- `food_items = 0`;
- `food_source_records = 0`;
- `food_ingestion_batches = 0`;
- `food_ingestion_runs = 0`;
- `food_catalog_generations = 0`;
- `food_catalog_generation_foods = 0`;
- `current_generation_id = NULL` and `pointer_revision = 0`;
- the released compatibility marker remained `20260724232734`.

The exact frozen migration was applied once through the connected tracked Supabase migration mechanism. Supabase generated physical identity:

`20260906200129_food_catalog_search_projection_v2`

Immediate structural/security read-back proved:

- both Plan 5 tables exist with RLS enabled;
- `service_role` has `SELECT` but no direct `INSERT`, `UPDATE`, `DELETE`, or `TRUNCATE` authority on the two Plan 5 tables;
- `anon` and `authenticated` have no direct table authority on the Plan 5 tables;
- `public.rebuild_food_catalog_search_projection_v2(uuid,text,text)` exists as `SECURITY DEFINER` and is executable only by `service_role` among the application roles;
- `public.search_food_catalog_v2(text,text,text,text,text,integer,text,text,text,jsonb)` exists as `SECURITY DEFINER`, `STABLE`, is executable by `authenticated` and `service_role`, and is denied to `anon`;
- the expected generation/context, trigram, FTS, protein, carbs, and fat indexes exist;
- `food_catalog_search_nutrition_policies = 0`;
- `food_catalog_search_documents = 0`;
- canonical Food/source/ingestion/generation data remained unpopulated;
- `current_generation_id = NULL` and `pointer_revision = 0`;
- the released compatibility marker remained `20260724232734`.

The registered Plan 5 Production verifier was then executed with all synthetic fixture mutations inside one transaction ending in `ROLLBACK`. It proved:

- Plan 5 schema/RLS/RPC privilege boundaries;
- null-safe strict numeric `gt`, `lt`, and `eq` filtering;
- deterministic SearchDocument rebuild equality;
- no convenience nutrition labels without explicit versioned policy authority;
- exact-policy High Protein / Low Carb label derivation using a rollback-only test policy;
- generation-bound search visibility;
- explicit language/script and market ranking behavior;
- numeric nutrient filters compose with AND semantics;
- High Protein + Low Carb presets compose with AND semantics;
- keyset cursors are bound to the exact search context and reject context reuse;
- deterministic repeated search results with bounded page size.

The verifier transaction rolled back successfully. Final zero-residue read-back proved:

- `food_items = 0`;
- `food_source_records = 0`;
- `food_ingestion_batches = 0`;
- `food_ingestion_runs = 0`;
- `food_catalog_search_nutrition_policies = 0`;
- `food_catalog_search_documents = 0`;
- `food_catalog_activation_sets = 0`;
- `food_catalog_generations = 0`;
- `food_catalog_generation_foods = 0`;
- `food_catalog_generation_events = 0`;
- `current_generation_id = NULL`;
- `pointer_revision = 0`;
- released compatibility marker `20260724232734` unchanged.

Plan 5 deliberately creates versioned nutrition-policy authority without inventing Product threshold values. No numeric High Protein or Low Carb threshold has been approved; the policy table remains empty. The rollback-only verifier policy is test evidence only and is not Product authority.

Migration application and verification performed no Food population, provider ingestion, persistent ingestion dry-run, activation, verification approval, Catalog Generation creation/promotion, current-pointer movement, deployment, compatibility-marker promotion, or Activity Catalog mutation. The machine ledger records this migration as `state = applied_version_alias` with Production version `20260906200129` and Production name `food_catalog_search_projection_v2`. Do not replay this migration.

## Food Catalog Plan 4 ingestion V2 — Production application 2026-09-06

The forward-only repository migration:

`20260904100000_food_catalog_ingestion_v2_authority.sql`

was independently squash-merged in PR #168, with merged `main` fixed at `19cdeecd2590381d9f74cba79f6ae6bfd482c551`. The merged file resolved to frozen Git blob:

`eb2cdc2ee16462d7712080a3e3532757ec093742`

Read-only Production preflight proved the target was Plaivra Production `bkwezjxvapaeasfvlhvv` in `eu-central-1`, the physical migration head remained `20260903210503_food_catalog_generation_authority`, no Plan 4 migration record existed, Plan 4 tables/columns/guards were absent rather than partially applied, canonical Food/source/ingestion/generation data remained empty, `current_generation_id = NULL`, and `pointer_revision = 0`. The frozen migration contains no Activity Catalog target.

The exact migration was applied once through the connected Supabase tracked migration mechanism. Supabase generated physical identity:

`20260906131808_food_catalog_ingestion_v2_authority`

Immediate structural/security read-back proved:

- exactly one migration-history record exists for `food_catalog_ingestion_v2_authority`;
- all nine Plan 4 authority tables exist and have RLS enabled;
- `service_role` has `SELECT` but no direct `INSERT`, `UPDATE`, `DELETE`, or `TRUNCATE` authority on those Plan 4 authority tables;
- `anon` and `authenticated` have no table mutation authority on the Plan 4 authority tables;
- all ten approved Plan 4 command RPCs exist as `SECURITY DEFINER`, are executable by `service_role`, and are not executable by `anon` or `authenticated`;
- the semantic-batch checksum constraint and partial unique semantic-identity index exist;
- the run lease-shape constraint and expected Plan 4 indexes exist;
- immutable-row triggers exist for command replay, manifest, materialized result, quarantine, quarantine resolution, reconciliation, release-diff, release-diff-record, and operational-event authority;
- the inherited Batch 0 `service_role` direct-mutation guard is installed on ingestion batches, runs, and batch membership;
- successful exact dry-run reconciliation freezes semantic batch identity, future dry-run attempts, manifest expansion, and batch membership;
- persisted-candidate and reconciliation code preserve deterministic batch-then-run lock order;
- Production mutation requires the exact live lease token/epoch and stale cross-attempt leases are terminalized before takeover;
- Production candidate persistence is bound to the exact approved per-record immutable manifest;
- quarantine writes are bound to reviewed manifest disposition/reason/evidence authority;
- reconciliation computes immutable mismatch authority including missing/extra/duplicate/idempotency/partial/quarantine/outcome-count divergence;
- release-diff classification and checksum are recomputed from immutable manifest authority;
- zero-record dry-run reconciliation has an explicit prepared-to-running start boundary;
- `food_items.serving_size` is nullable as required for structured serving evidence.

Rollback-only synthetic Production verification then proved the executable boundaries without leaving Product data behind:
- zero-record dry-run reconciliation starts and completes successfully;
- successful reconciliation freezes the semantic batch and rejects a fresh mutable dry-run attempt;
- inherited Batch 0 `service_role` direct DML is rejected for Plan 4 semantic authority;
- a live cross-attempt Production lease cannot be stolen;
- an expired prior attempt is terminalized as `cancelled` before takeover;
- `lease_lost` and `lease_takeover` lifecycle events are recorded correctly.

The verification transaction was rolled back. Final read-back proved:

- `food_items = 0`;
- `food_source_records = 0`;
- `food_ingestion_batches = 0`;
- `food_ingestion_runs = 0`;
- Plan 4 manifest/materialized/quarantine/reconciliation/release-diff/event rows = 0;
- `food_catalog_generations = 0`;
- generation Food/event rows = 0;
- `current_generation_id = NULL`;
- `pointer_revision = 0`.

Migration application and verification performed no Food population, USDA/FDC/FNDDS/provider ingestion, persistent dry-run batch execution, Production candidate materialization, activation, verification approval, Catalog Generation creation, generation promotion, current-pointer movement, runtime/member cutover, deployment, or Activity Catalog mutation. The released compatibility marker remains `20260724232734`. The machine ledger records this migration as `state = applied_version_alias` with Production version `20260906131808` and Production name `food_catalog_ingestion_v2_authority`. Do not replay this migration.

## Food Catalog Plan 3 generation authority — Production application 2026-09-03

The exact repository migration:

`20260902150000_food_catalog_generation_authority.sql`

was independently verified on integrated `main` at immutable Git blob:

`65cd33d5a6e8bc7af08ba8079fff8e9da6a68122`

Read-only Production preflight proved the target was Plaivra Production `bkwezjxvapaeasfvlhvv` in `eu-central-1`, both prior Plan 1 Food Catalog migrations were present, Plan 3 was not already applied, no newer unexpected migration existed, the Plan 3 relations/functions and new named constraints/index were absent, verification-chain duplicate-root/supersession counts were zero, and canonical Food data remained unpopulated.

The frozen migration was applied once through the Supabase migration mechanism. Supabase generated physical identity:

`20260903210503_food_catalog_generation_authority`

Immediate read-back proved:

- exactly one migration-history record exists for `food_catalog_generation_authority`;
- all 16 Plan 3 authority tables exist with RLS enabled;
- `anon` and `authenticated` have neither direct read nor direct mutation authority on those Plan 3 authority tables;
- `service_role` retains explicit `SELECT` authority but has no direct `INSERT`, `UPDATE`, `DELETE`, or `TRUNCATE` authority on those tables;
- all eight approved Plan 3 command RPCs exist as `SECURITY DEFINER`, are executable by `service_role`, and are not executable by `anon` or `authenticated`;
- the single verification-chain root index and supersession uniqueness authority exist;
- the activation eligibility predicate includes source/legal, identity, nutrition-basis, display-identity, eligibility, and zero-blocker requirements;
- validation report checksums are recomputed from normalized trusted database authority at the persistence boundary;
- promotion deterministically locks activation grants and re-checks invalidation; invalidation locks its exact grant row;
- canonical Food rows remain zero and Plan 3 operational rows remain zero;
- the current-generation singleton remains the null bootstrap row with `pointer_revision = 0`.

Migration application performed no Food population, USDA/provider ingestion, activation-set execution, activation grant execution, real generation creation, generation promotion, rollback, visibility/runtime cutover, deployment, or Activity Catalog mutation. The released compatibility marker remains `20260724232734`. The machine ledger records this migration as `state = applied_version_alias` with Production version `20260903210503` and Production name `food_catalog_generation_authority`. Do not replay this migration.

## Food Catalog Intelligence Plan 1 semantic correction — Production application 2026-09-01

Planner independent QA/QC on PR #162 identified two semantic gaps after the original Plan 1 core migration had already been applied to Production. The forward-only corrective repository migration is:

`20260901174500_food_catalog_plan1_semantic_corrections.sql`

It adds only two database invariants:

- household/non-direct Food serving conversions require source-backed `source_record_id` provenance in addition to their positive gram weight;
- Food names with `origin = 'source'` or `name_role = 'source_name'` require `source_record_id` provenance.

The existing composite `(source_record_id, food_id)` foreign keys continue to enforce same-Food provenance. Direct `g`/`ml` serving bases remain valid without a source record, and curated aliases/transliterations remain eligible for `source_record_id IS NULL` when they do not claim source semantics.

After independent re-review of exact correction head `51b380019db205dff61505a0fdee54a409ce9657`, the Planner explicitly authorized exact Production application and reconciliation of this migration only. Immediately before apply, read-only Production preflight proved:

- `food_items = 0`;
- `food_source_records = 0`;
- `food_serving_options = 0`;
- `food_names = 0`;
- `20260901165219_food_catalog_intelligence_core` was present in Production migration history;
- no `food_catalog_plan1_semantic_corrections` migration identity was present;
- the repository migration remained at reviewed blob `1e4dff8b5fea6d8d8b60fc78a77033b32e07ff35`.

The exact migration was applied once to Plaivra Production. Supabase generated physical identity:

`20260901183021_food_catalog_plan1_semantic_corrections`

Production read-back then proved:

- exactly one Production migration-history record exists for `food_catalog_plan1_semantic_corrections`;
- `food_serving_options_source_backed_weight_check` exists with effective authority `unit_code IN ('g','ml') OR (gram_weight IS NOT NULL AND source_record_id IS NOT NULL)`;
- `food_names_source_provenance_check` exists with effective authority `(origin <> 'source' AND name_role <> 'source_name') OR source_record_id IS NOT NULL`;
- the composite `(source_record_id, food_id)` foreign keys still reference `food_source_records(id, food_id)` for both `food_serving_options` and `food_names`, preserving same-Food provenance;
- `food_items = 0`;
- `food_source_records = 0`;
- `food_serving_options = 0`;
- `food_names = 0`;
- physical Production migration history was 117 records at that reconciliation point;
- the released compatibility marker remains `20260724232734`.

The machine ledger therefore records this migration as `state = applied_version_alias` with Production version `20260901183021` and Production name `food_catalog_plan1_semantic_corrections`. No Food population, provider ingestion, activation, Catalog Generation promotion, compatibility-marker promotion, application deployment, Activity Catalog mutation, PR merge, or Plan 2 work was authorized or performed by this reconciliation. Do not replay this migration.

Do not edit or replay the already-applied `20260901153000_food_catalog_intelligence_core.sql` migration.

## Food Catalog Intelligence Plan 1 Production application — 2026-09-01

Repository migration `20260901153000_food_catalog_intelligence_core.sql` was applied exactly once to Plaivra Production after the repository owner explicitly authorized this Production application while closing PR #162. Supabase recorded the generated physical identity:

`20260901165219_food_catalog_intelligence_core`

Before application, read-only Production preflight proved:

- `food_items = 0`;
- `food_source_records = 0`;
- the Plan 1 V2 core relations were absent;
- Production history did not already contain `food_catalog_intelligence_core`.

Immediate read-back after application proved:

- `food_items = 0`;
- `food_source_records = 0`;
- `food_nutrition_revisions = 0` rows;
- `food_serving_options = 0` rows;
- `food_names = 0` rows;
- `food_taxonomy_assignments = 0` rows;
- `food_market_assignments = 0` rows;
- `food_verification_assertions = 0` rows;
- `food_merge_events = 0` rows;
- the six approved taxonomy namespaces exist;
- the fourteen approved initial `primary_food_group` nodes exist;
- the nine approved Market Scope Registry rows exist;
- the three approved memberships `DE → EU`, `SA → GCC`, and `AE → GCC` exist;
- all eleven new core relations have RLS enabled;
- `anon` and `authenticated` have no table grants on the new core relations;
- `service_role` retains the intended internal authority.

The controlled taxonomy and market registry rows are reference authority only; this application did **not** populate any canonical Food, source record, nutrition fact, serving fact, localized Food name, taxonomy assignment, market assignment, verification assertion, or merge event.

The owner authorization was limited to applying and reconciling this Plan 1 migration. It did not authorize Food population, provider ingestion, activation, Catalog Generation promotion, consumer cutover, Plan 2, compatibility-marker promotion, application deployment, or any Activity Catalog mutation. The released compatibility marker remains `20260724232734`. Do not replay this migration.

## Food Catalog and nullable Meal Plan Production applications — 2026-08-30

The following repository migrations were applied exactly once to Plaivra Production after explicit user authorization and exact-content verification, in repository chronological order:

1. `20260830011407_food_catalog_population_readiness.sql` → `20260830170226_food_catalog_population_readiness`
2. `20260830155245_nullable_meal_plan_nutrition_snapshots.sql` → `20260830170301_nullable_meal_plan_nutrition_snapshots`

Read-only Production preflight before the first application proved:

- `food_items = 0`;
- `food_source_records = 0`;
- Batch 0 ingestion tables/columns were absent;
- the legacy Food provenance uniqueness authority was present;
- all four `user_meal_plan_items` core nutrition columns were still `NOT NULL`.

Read-back after the Food Catalog Batch 0 migration proved:

- `food_items = 0` and `food_source_records = 0`;
- `food_ingestion_batches = 0`;
- `food_ingestion_runs = 0`;
- `food_ingestion_batch_records = 0`;
- `food_barcodes = 0`;
- `food_market_relevance = 0`;
- `brand_name` exists;
- `is_market_global` retains `DEFAULT false`;
- all four canonical Food core nutrition columns are nullable.

Read-back after the nullable Meal Plan migration proved:

- all four `user_meal_plan_items` nutrition snapshot columns are nullable;
- non-negative CHECK authority remains present for `calories`, `protein_g`, `carbs_g`, and `fat_g`;
- Food Catalog and ingestion tables remain unpopulated.

These applications did **not** populate Food, execute provider/source imports, promote the compatibility marker, deploy application code, start Batch 1, or mutate Activity Catalog Production. The released compatibility marker remains `20260724232734`. Do not replay either migration.

## Nutrition V1 runtime compatibility baseline

At Nutrition V1 feature closure, Production `/api/version` reported:

- Nutrition V1 feature squash / first verified Production commit: `0efddc0d6969487eb4105fccc02f3b629efbab91`
- `schemaCompatibilityVersion = 2`
- `expectedDatabaseMigrationVersion = 20260724232734`
- `databaseMigrationVersion = 20260724232734`
- `migrationLedgerReconciliationState = reconciled`
- `pendingMigrationCount = 0`
- `schemaAppliedUntrackedCount = 0`
- `unresolvedMigrationCount = 0`
- `migrationVersionCompatible = true`
- `migrationLedgerReconciled = true`
- `schemaCompatible = true`
- `releaseReady = true`

This is the verified Nutrition V1 closure baseline, not a claim about permanently current physical Production migration identity. Documentation-only and later product/schema commits can advance Git, deployed commit identity, and physical migration history. Exact current runtime identity must be verified live from GitHub `main`, Vercel, and Production `/api/version`.

Physical schema advancement and compatibility-marker promotion are separate authorities. The 2026-08-30, 2026-09-01, 2026-09-03, and 2026-09-06 schema applications did not change the released compatibility marker because the runtime compatibility contract remains anchored to marker `20260724232734`.

## Immutable migration rules

- Never rewrite an applied Supabase migration.
- Repository migration filenames remain immutable after application.
- Generated Production identities are recorded as aliases in the machine ledger where Supabase applied a repository migration under a different physical timestamp.
- Do not replay an `applied` or `applied_version_alias` migration.
- An ambiguous apply result must be reconciled read-only against Production history before any retry.
- Migration-history repair is metadata-only and allowed only after proving exact duplicate identity/statement conditions; it must never be used to hide schema or application-data divergence.
- Activity Catalog migrations remain separate from the Main Plaivra migration ledger.

## Workout History generated identities

The nine Workout History migrations were applied exactly once to Plaivra Production on 2026-08-02 under generated aliases. Their immutable mappings remain recorded in `supabase/migration-ledger.json` and must not be replayed.

The current generated Production identities are:

1. `20260802113958_workout_history_verified_records`
2. `20260802114200_workout_history_correction_and_soft_delete`
3. `20260802114311_workout_history_repeat_session`
4. `20260802114332_workout_history_verified_record_authority_hardening`
5. `20260802114422_workout_history_verified_record_rebuild`
6. `20260802114455_workout_history_set_detail_patch_semantics`
7. `20260802114534_workout_history_correction_muscle_reconcile`
8. `20260802114654_workout_history_keyset_read_authority`
9. `20260802114733_workout_history_filter_options`

## PCS-2 generated identity

Repository migration `20260803152000_private_app_bootstrap_v1.sql` was applied exactly once as generated Production identity `20260803173755_private_app_bootstrap_v1`.

The compatibility marker remained unchanged and Activity Catalog was not modified.

## P0 onboarding Production repair

Repository migration `20260804174500_fix_profiles_update_policy_recursion.sql` was applied exactly once as generated Production identity `20260804180932_fix_profiles_update_policy_recursion`.

The repository filename and Production version differ, so the machine ledger preserves the immutable mapping as `applied_version_alias`. Do not replay it.

## Plan 7 Task 16 retirement prerequisite — applied and reconciled (2026-10-08)

Repository migration `20261008060000_food_catalog_plan7_retirement_prerequisite.sql` was applied exactly once to Plaivra Production as generated identity `20261008123814_food_catalog_plan7_retirement_prerequisite` from reviewed Git blob `ffaab3ba8d0dcbecff643658152fa51a970ff56c` after exact-head green QA and explicit owner authorization.

Post-apply read-back proves 129 physical migration records with head `20261008123814_food_catalog_plan7_retirement_prerequisite`. The migration is non-destructive prerequisite work only: current Search V2 and canonical account purge no longer reference `public.food_personal_corrections`; the retained old Food Library RPC still exists but runtime EXECUTE is revoked for anon/authenticated/service_role. Owner/catalog counts are unchanged.

The repository ledger is reconciled at `productionMigrationCount = 63`, `productionRecordCount = 129`, `schemaVerifiedUntrackedCount = 0`, `pendingCount = 0`, `unresolvedCount = 0`, and `historyRepair.state = reconciled`. The released compatibility marker remains `20260724232734`. No destructive retirement DROP, Food population, generation promotion, compatibility-marker promotion, or Activity Catalog mutation occurred. Do not replay the applied migration.

## Plan 7 Task 17 retirement contract — applied and reconciled (2026-10-08)

Repository migration `20261008202500_food_catalog_plan7_retirement_contract.sql` was applied exactly once to Plaivra Production as generated identity `20261008224322_food_catalog_plan7_retirement_contract` from reviewed Git blob `fdf055f3be40ccad83bd7cf4721cee9654da61c4`.

Immediate pre-apply read-only verification proved:
- Production physical head was `20261008123814_food_catalog_plan7_retirement_prerequisite`;
- `public.food_aliases = 0` rows;
- `public.food_market_relevance = 0` rows;
- the old Food Library RPC existed but anon/authenticated/service_role EXECUTE was revoked;
- `food_aliases` had no dependency except that same old RPC;
- `food_market_relevance` had no function/view dependency.

The apply retired exactly:
- `public.search_nutrition_food_library(text,text,text,integer,text,text,text,jsonb)`;
- `public.food_aliases`;
- `public.food_market_relevance`.

Post-apply read-back proves 130 physical migration-history records with head `20261008224322_food_catalog_plan7_retirement_contract`. Retained owner/current/search/security authority remains present, owner/catalog counts are unchanged, and the released compatibility marker remains `20260724232734`.

Repository ledger state is reconciled with `productionMigrationCount = 63`, `productionRecordCount = 130`, `schemaVerifiedUntrackedCount = 0`, `pendingCount = 0`, `unresolvedCount = 0`, and `historyRepair.state = reconciled`. No Food population, provider ingestion, activation, generation promotion, compatibility-marker promotion, deployment, Activity Catalog mutation, or Plan 8 work occurred. Do not replay the applied migration.

## Plan 9 USDA Foundation human review migration — pending (2026-10-13)

Repository migration `20261013040000_food_catalog_plan9_batch_review_authority.sql` is **pending only**; it has not been applied to Plaivra Main Production. The historic Production migration head remains `20261008224322_food_catalog_plan7_retirement_contract`, and its previous 130 physical records must not be replayed. The Plan 9 addition requires exact-head green chronological migration replay, immutable diff review, verified rollback/recovery checkpoint and direct ACL/trigger audit before the schema-only Production apply. A schema apply does **not** authorize batch registration, persisted DB dry run, provider ingestion, Activation Set/Grant, generation creation/promotion, Product deployment, or Activity Catalog changes. Governed human batch approval also requires a real active Principal/Owner; zero Production principals is a separate recovery/bootstrap blocker.

## Plan 9 narrow batch-review schema migration — applied and read back (2026-10-13)

The immediately preceding Plan 9 pending snapshot is historic: the approved repository migration `20261013040000_food_catalog_plan9_batch_review_authority.sql` was subsequently **applied once** to Plaivra Main Production as generated identity **`20261013034307_food_catalog_plan9_batch_review_authority`** from PR #188 reviewed Git blob `b52377cfa44049ab6bff0776b056ea6edb4cc66b`. Clean chronological replay, rollback-only human-auth/CAS/semantic/reconciliation checks and local database verification preceded the schema apply. Post-apply verified 131 physical migration-history records, the postgres-owned SECURITY DEFINER `public.food_catalog_review_ingestion_batch_v1(jsonb)` present with EXECUTE authenticated=true, anon=false, service_role=false, and constrained `food.ingestion.review` capability. Previous capability values remain supported; no generic DML privilege was introduced. All Food, batch, run, generation, SearchDocument, governance-principal and governance-audit counts remain zero; `current_generation_id` is NULL. Reconciled repository ledger at the first Plan 9 schema apply: 63 exact-file applied entries, the added Plan 9 migration as an applied-version alias, zero pending/unresolved, and 131 physical Production records. Released compatibility marker was not promoted. **Do not replay the applied schema.** Schema apply is **not** approval for Production dry-run batch registration, Food ingestion, activation, generation promotion or Product deployment; a real active governance Owner/principal must still be lawfully established before human batch review can be exercised.

## Plan 9 review decision NULL-hardening — forward migration pending (2026-10-13)

Pending repository migration `20261013050000_food_catalog_plan9_review_decision_hardening.sql` is a **new, forward-only** replacement of the Plan 9 review RPC function body: a missing or JSON-NULL `decision`, `expectedReviewState`, `source`, or `expectedMutations` must never pass PL/pgSQL three-valued `IF` checks and accidentally take the rejection branch. The function preserves the existing human-only grants, actor/capability policy, complete reconciled dry-run binding, CAS transitions and governance audit. The original Production-applied `20261013040000` repository migration remains immutable. Disposable chronological replay and rollback-only adversarial SQL passed in PR #188 run `38344452605`; that run's ledger job was blocked solely because this pending migration was not yet documented here. Present Main physical head remains `20261013034307` with 131 records, 63 exact-file applied ledger entries, and one correction migration pending, so this is **not release-ready** until the schema-only Production application, exact generated alias reconciliation and final CI. No Production Food data write is authorized. Do not replay applied migrations.

## Plan 9 NULL-review decision hardening — applied, ledger reconciled (2026-10-13)

The prior pending section is superseded. The forward-only repository migration `20261013050000_food_catalog_plan9_review_decision_hardening.sql`, unchanged Git blob `11977f6a052ca67fef9b83164bd46b38fe597521`, was applied once to Main Production as **`20261013040648_food_catalog_plan9_review_decision_hardening`**. The original Plan 9 migration `20261013040000...` remains immutable and is **not replayed**. Following applied migration verification, the remote Supabase migration list contains **132 physical migrations** ending with `20261013034307_food_catalog_plan9_batch_review_authority` then `20261013040648_food_catalog_plan9_review_decision_hardening`. The repository ledger has **63** exact-file `applied` records, both Plan 9 migrations correctly mapped as `applied_version_alias`, zero pending/unresolved and reconciled history. This distinction is essential: aliases contribute to the Production physical total but **not** `productionMigrationCount`. Disposable chronological replay and adversarial SQL proved explicit NULL-decision/expected-counts failure before Production apply; the post-apply live function definition confirms guards, retained authenticated-only EXECUTE, and no Food, batch, governance-principal or generation changes. The historic released schema compatibility marker remains separate from physical head and unchanged. Continue only with distinct Owner recovery and exact Production data-operation authorization. See `docs/architecture/food-catalog-plan9-1a1-readiness-evidence.md`.

## Plan 9 real USDA 1A1→1A2 cross-batch immutable-fact correction — PENDING (2026-10-13)

Repository migration `20261013060000_food_catalog_plan9_cross_batch_source_fact_idempotency.sql` is a **new forward-only correction**, not an edit to an applied file. In the disposable real USDA 80→363 original source integration, [run 38358309988](https://github.com/ahmedmohameda7222-ship-it/gymsands/actions/runs/38358309988) confirmed 1A1 MATCH preserved canonical IDs but duplicate immutable source facts were appended across batch boundaries: nutrition revisions 80→160, names 80→160, servings 76→152 for the same 80 source records. This correction changes only `public.food_catalog_ingestion_persist_candidate_v2(jsonb)` to reuse already materialized identical versioned source facts across batches while still recording new batch participation. It retains exact per-record manifest authority, lease, reconcile, idempotent operation IDs, source association checks and service-role-only invocation privileges.

The new migration is **pending**, with ledger `pendingCount=1`, `unresolvedCount=1`, repair state `pending`, and actual Main Production physical migration head unchanged `20261013040648` (132 records). Before applying: prove clean chronological disposable replay and actual 1A1→1A2 SQL RPC E2E **GREEN**, confirm schema diff/security/grants, recoverable schema checkpoint, and exact Main migration history; after applying record the actual generated Production alias rather than conflating it with the repo filename. This schema-only migration has preexisting user approval, but **does not authorize** actual human Owner grants, Production Food batch registration/dry run, draft ingestion, activation, generation promotion, compatibility-marker changes or Product deployment. Do not replay already-applied migrations.

## Plan 9 real USDA cross-batch fact correction — APPLIED, ledger reconciled (2026-10-13)

The prior pending paragraph is superseded. Exact repository migration `20261013060000_food_catalog_plan9_cross_batch_source_fact_idempotency.sql` (Git blob `ff074d50fa1df4ab250a61f68568e0a54dfb7441`) was applied **once** to Main Production through the existing schema-only authorization as generated migration **`20261013070122_food_catalog_plan9_cross_batch_source_fact_idempotency`**. Supabase Main now has **133** physical migration records, ending at `20261013070122`. Ledger classification is `applied_version_alias`, repository exact-file applied count **63**, `pendingCount=0`, `unresolvedCount=0`, repair `reconciled` and `productionRecordCount=133`. Historical Plan 9 schema migrations `20261013040000` and `20261013050000` were **not** edited or replayed.

The frozen forward-only function replacement passed clean disposable chronological replay, database-verification tests and actual [80→363-source-record PostgreSQL + command-service + review RPC integration #38359339102](https://github.com/ahmedmohameda7222-ship-it/gymsands/actions/runs/38359339102). After application, read-only verification showed the postgres-owned `SECURITY DEFINER` ingestion persistence RPC still has `service_role` EXECUTE=true, `anon/authenticated` EXECUTE=false and contains the cross-batch source-fact guard. The human review RPC retains `authenticated` EXECUTE=true, `anon/service_role` false. Food/source/batch/run/materialization/name/nutrition/serving/Owner/grant/generation/search counts remained **zero**, current generation `NULL`, released schema compatibility marker `20260724232734` unchanged. No Production data-operation authorization was inferred. Do not replay this applied migration.

## MCP refresh and workout catalog linkage — APPLIED (2026-12-24)

Owner-authorized exact migrations were applied once to Plaivra Main Production after matching both original deployed function bodies against the repository and rerunning isolated PostgreSQL refresh/plan/snapshot checks. The provider generated distinct immutable migration identities:

- `20261224100000_mcp_rotating_refresh_tokens.sql` (blob `7952c3cb01f2be9b9e482627a99af45c81ca24df`) → `20261224110902_mcp_rotating_refresh_tokens`.
- `20261224110000_mcp_workout_catalog_snapshot_linkage.sql` (blob `8c39ed850b2ce97ca5b3887153c153d7a1d268bb`) → `20261224110914_mcp_workout_catalog_snapshot_linkage`.

Readback: all four changed function bodies exactly match the reviewed repository versions; refresh rotation/revocation execute only by postgres/service_role, freeze executes only by postgres, existing OAuth RLS stays enabled. The physical migration count is **135**, exact-file applied repository entries **63**, pending/unresolved **0**, reconciliation `reconciled`. Before/after counts: 25 OAuth tokens, 18 muscle snapshots, nine verified provider links; no existing refresh grant, historical snapshot rewrite, catalog mutation, or compatibility marker change. The deployed marker remains `20260724232734`. No app deployment or full live ChatGPT exercise workflow was performed. Do not replay either migration.

## Workout History first-page read bundle — APPLIED (2026-12-24)

Owner-authorized additive read-only migration `20261224123000_workout_history_first_page_bundle.sql` (Git blob `17faf8efbf86be8d2c6d18a2989b995eb520eb6e`) applied once to Main Production as `20261224113932_workout_history_first_page_bundle`. No prior RPC replaced, no user records changed. Existing private root body and actor guard independently matched the repository. 81 isolated PostgreSQL-engine parity/authorization checks passed; live readback confirmed exact body MD5 `7f14e35e2bf0067576786cb902843083`, postgres owner, stable SECURITY DEFINER with empty search path; anon EXECUTE=false and authenticated/service_role=true. Synthetic owner query returned typed empty roots and zero eligible count; foreign synthetic actor rejected with 42501. Production physical history is 136, exact-file applied count 63, pending/unresolved 0; existing compatibility marker unchanged at `20260724232734`. The app candidate still needs verification and deployment; no deployment performed by this migration. Do not replay.

## Dynamic workout training phases — APPLIED (2026-12-24)

differs; exact repository Git blob dada425d547af87f294a8eb6208f9e5b2247b124 applied once to owner-authorized Plaivra Main Production as generated identity 20261224161200_workout_program_phases. Preflight six existing workout functions matched the released repository logic, schema columns were absent, and the previous physical migration count was 136. Native PostgreSQL 15 fixture 17/17 and PostgreSQL 17 workout-chain/session verification passed locally. Live readback: all 17 new/replaced function bodies exactly match the migration; public RPCs restricted to authenticated/service_role, private functions inaccessible to those roles, phase table RLS enabled. Plans/days/exercises/scheduled/workouts/snapshots counts unchanged (3/5/8/24/2/2); no phase or actual account plan created. Physical history now 137; exact-file count remains 63; compatibility marker 20260724232734 unchanged. Applied prior to app merge. Do not replay.

## Independent MCP read budget — APPLIED (2026-12-24)

differs; exact repository Git blob 5e57f7e91bec4d6b583246e53367b51ee81ffa01 applied once to owner-authorized Plaivra Main Production as generated identity 20261224174635_mcp_read_rate_limit. Physical migration history 137 to 138; exact-file count remains 63. Live readback: read RPC body MD5 50c11f1bc774d42681a05584b2441023 exactly matches reviewed SQL; old write RPC body MD5 167d1cbeeaafa84118b98c19c16b79e6 unchanged; 26 rate rows preserved, all three read columns present, RLS true, security invoker, anon/authenticated EXECUTE false and service_role true. Local actual PostgreSQL-engine probe verified both boundaries, mixed independent lanes, independent reset, per-connection isolation and cascade deletion. Compatibility marker unchanged. Do not replay.

## Personal exercise and workout workload model — APPLIED (2026-12-24)

Both exact reviewed migrations were applied once to owner-authorized Plaivra Main Production:
- `20261224190000_mcp_user_custom_exercise.sql` (blob `608cc53be79a3acaa04e0d379495a0727dd17e12`) → `20261224175846_mcp_user_custom_exercise`.
- `20261224190100_custom_exercise_workload_model.sql` (blob `82f6b70a86567edec367fb45fc9648c418a85a09`) → `20261224175853_custom_exercise_workload_model`.

Live post-apply readback: 140 physical records, all six final routine bodies match source hashes; creation RPCs service-role only, private routines inaccessible to anon/authenticated/service_role, publication access unchanged. Existing custom table RLS preserved, non-null workload model defaults to resistance sets with two allowed values and immutable trigger. Custom rows remained zero. Exact-file count 63, pending/unresolved zero, history reconciled; schema compatibility marker not changed by either migration. No personal exercise or plan created. Do not replay.

## Library V2 session mapping bridge — applied and reconciled (2026-12-25)

Owner-authorized reviewed blob b180b4975365f1e101dd298983fdf04a7f090384 applied once to Main Production as 20261225165641_library_v2_session_mapping_bridge. Verified 584/584 exact published Library V2 profiles, canonical identities, mapping entries, provenance and local checksums; 575 new verified links, nine existing identities preserved. Three routine bodies match reviewed SQL, actor and grant boundaries verified, 10 custom exercises, three snapshots, snapshot-item and scheduled-session aggregate hashes and compatibility marker unchanged. Do not replay. The published source is immutable Library release `e6dc6eaf-aba2-5be5-b089-331aeee4f023`, checksum `7a53113b410cb6fb6d8846eaf6a356e06df09b502a573738990c225c83a095b4`. Supabase generated version `20261225165641`, repository migration `20261225161759_library_v2_session_mapping_bridge.sql`. Physical records: 141; exact-file count: 63; pending and unresolved: 0. No historical snapshot, schedule, or personal exercise edits. Compatibility marker remains `20260724232734`.
