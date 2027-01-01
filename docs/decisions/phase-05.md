# Phase 5 decisions

## 23 · Explicit collection policies

A field-wise merge is inappropriate for a stock balance or an authoritative workflow. Keep strict overlap behavior by default. Declare `fields` or `appendOnly` in the schema shared with the service. The schema signature catches accidental policy changes on reopen. Existing unmodified schemas continue working. Policy migration requires a future plan for earlier edits without before-images.

## 24 · Capture intent and prepare separately

A version detects a race but cannot identify the fields that changed. Capture the prior document with the local operation. Keep proposed merged values in separate per-operation drafts so the original evidence survives retries. Compare at the same top-level granularity as local patching. Preserve an edit's intent even when one intermediate page happens to agree with it. The extra reads, retained values and storage cost are deliberate. Revisit with measured workloads and privacy requirements.

## 25 · Use the authorized change feed

Error replies stay free of record data. Only a definite conditional failure allows releasing the exact matching prepared upload. A combined pass reads the feed and tries that group once more. Receipt loss requires identical replay. A second race stops the pass. This reuses authorization and checkpoint atomicity but requires read access, retained history and potentially multiple pages. Retry scheduling belongs to Phase 6.

## 26 · Require a current decision

Store a fresh review ID for each new dispute. Resolve against the stored evidence inside the same transaction as changes to records and pending work. A tombstone hides a stale row immediately. Keep the candidate available for review. Reconfirm a stale delete against live data. Never resurrect a reserved key. Explicit cancellation is restricted to whole groups on one key without outside dependents. This leaves some disputes blocked until broader recovery support exists.

## 27 · Reconcile immutable events

Overwriting a count loses independent sales. Enforce append-only grants at the service and guard local writes. Identify each movement independently of its transport attempts. Sum signed deltas using exact integers and reject results outside the portable safe range. Surface shortages explicitly. Future limited-resource workflows need business decisions on reservations, quotas or online checks.

[Brief](../../phases/phase-05.md) · [API](../api/conflicts.md) · [Real engine tests](../../tests/server/conflicts.ts)
