# Plaivra ChatGPT App

**Version:** 2026.2  
**Status:** ChatGPT app source of truth

## 1. Purpose

Plaivra connects a user's persistent fitness context and structured tracking account to ChatGPT.

The integration lets ChatGPT:

- retrieve only task-relevant authorized context;
- avoid asking the user to repeat known profile information;
- create or update structured Plaivra records through authorized tools;
- explain progress using user-owned data.

Plaivra remains the durable storage, visualization, execution, correction, history, privacy, and permission layer.

## 2. User experience

```text
User selects Plaivra in ChatGPT
→ Connect
→ Plaivra login
→ explicit permission consent
→ return to ChatGPT
→ ask for an advisory or executable task
→ ChatGPT reads minimum context
→ ChatGPT calls Plaivra tools when needed
→ Plaivra stores and displays confirmed results
```

The final public flow must not require copied tokens, copied connection UUIDs, or manual client-ID configuration.

## 3. Public v1 boundaries

Public v1 should be a curated MCP app. Custom ChatGPT UI may be added selectively later.

Include:

- connection/capability status;
- training and nutrition context projections;
- meal-plan and workout-plan read/write, including authoritative Exercise Library search;
- food, workout, hydration, grocery, task, and progress actions;
- correction and deletion tools with appropriate confirmation.

Exclude:

- admin tools;
- deprecated aliases;
- AI action-request queue tools;
- internal debugging and operational tools;
- unrestricted full-profile exports;
- detailed medical-condition, medication, clinician-note, treatment, pregnancy-medical, and eating-disorder tools;
- tools without explicit output schemas and production tests.

## 4. Public tool requirements

Every public tool must define:

- canonical name;
- clear neutral title and description;
- strict input schema;
- explicit output schema;
- required OAuth scopes;
- read/write/destructive/idempotent annotations;
- server-side ownership checks;
- bounded structured output;
- safe error behavior;
- positive, negative, authorization, and retry tests.

The machine-readable public catalog is [`public-tool-catalog.json`](public-tool-catalog.json). It is the repository catalog authority for the current allowlist, replacements, and retired tools.

## 5. Context architecture

Public context tools return task-specific projections, not the full account.

Required examples:

- `get_training_planning_context`;
- `get_nutrition_planning_context`;
- `get_workout_adjustment_context`;
- `get_daily_execution_context`;
- `get_progress_summary_context`.

Final names may change, but the minimum-context rule may not.

## 6. Functional constraints

Plaivra may expose user-authored functional fitness constraints after separate permission, such as movements or activities to avoid.

Public v1 must not expose detailed clinical records or infer diagnoses.

## 7. Authentication

CIMD is the target ChatGPT client-identification architecture. See `cimd-authentication-architecture.md`.

The MCP server validates token signature, issuer, audience/resource, expiry, scope, active connection, current saved permissions, user ownership, and revocation on every request.

### CIMD launch implementation

Plaivra advertises OAuth 2.1 authorization-code + PKCE S256 and `client_id_metadata_document_supported: true`. ChatGPT supplies an HTTPS Client ID Metadata Document URL as `client_id`; Plaivra fetches that exact URL without redirects, restricts metadata/JWKS origins through `PLAIVRA_CIMD_ALLOWED_ORIGINS`, requires an exact registered redirect URI, and intersects the advertised token authentication methods. `private_key_jwt` is preferred over `none` when both sides support it.

Signed client assertions are verified against a same-origin JWKS with bounded algorithms, `kid`, signature, issuer, subject, token-endpoint audience, `iat`, `nbf`, `exp`, and unique `jti`. Plaivra stores only a keyed digest of the assertion ID for replay protection. Opaque access tokens remain server-side digests and are checked for issuer, resource, not-before, expiry, explicit revocation, connection ownership, active connection, saved permissions, and scopes on every MCP request.

This follows the current [OpenAI Apps SDK authentication guidance](https://developers.openai.com/apps-sdk/build/auth). The implementation does not advertise DCR or OIDC and does not honor `id_token_hint`; those capabilities must not be claimed until separately implemented and tested.

CIMD token exchange issues a rotating refresh token in addition to the seven-day access token. Refresh grants are bound to the original client, resource, account and connection, and never broaden the original scope. A refresh token expires after 90 days of inactivity; every successful rotation renews that window. Explicit disconnect, revocation, expired grants or replay invalidate authorization. Refresh digests are retained only under the existing approved cleanup policy, and raw tokens are never stored. Existing access-only credentials need one new consent after this migration and deployment.

Manual UUID/client-secret setup is retired. The connection begins in ChatGPT, and Plaivra creates the user-owned connection only after signed continuation validation, Plaivra authentication, eligibility checks, permission minimization, and explicit OAuth consent. Repository implementation does not prove OpenAI Platform configuration or a successful production connection.

## 8. Execution rules

- Advisory requests remain read-only.
- Executable requests require clear user intent and appropriate tool permissions.
- Destructive actions require explicit confirmation before the tool call.
- No success claim before a successful tool result.
- Repeated calls must be idempotent where duplication is harmful.
- Before creating workouts, use `search_exercises` to select exact verified exercise IDs and names. The server independently resolves the full plan against the same authoritative catalog used by the manual plan picker before committing a transaction. Active plans require explicit unique weekdays. Ambiguous, mismatched, inaccessible or missing exercises are rejected without saving a partial plan. Verified identity without a reviewed mapping is reported as unmapped, never guessed.
- ChatGPT-created records are normal user-owned Plaivra records and remain editable/deletable.

## 9. Submission readiness

Before submission:

- deploy the exact reviewed commit;
- scan the production MCP catalog;
- complete CIMD/OAuth production tests;
- provide a synthetic fully featured reviewer account;
- provide privacy, terms, support, and domain-verification endpoints;
- test read, write, destructive, denied, revoked, retry, duplicate, and cross-user scenarios;
- ensure the submitted tool catalog exactly matches documentation and evidence.
