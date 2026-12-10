---
type: process
status: active
owner: engineering-lead
updated: 2026-12-10
department: engineering
capability: release-order-importer
role: engineering-lead
voice: company
inputs:
  - id: release-candidate
    type: brief
    required: true
stages:
  - id: prepare
    role: engineering-lead
    outcome: "Prepare the rollout record with evidence and exceptions."
    inputs: [release-candidate]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked rollout record and the authority\u2019s decision."
    outputs: [rollout-record]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: rollout-record
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "Representative replays balance, duplicate deliveries are idempotent, and the rollback rehearsal preserved writes."
    checker: product-lead
gates:
  - id: decision
    authority: engineering-lead
    at: decide
completion:
  evidence: [rollout-record, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/release-order-importer-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Release an Order Importer Change

Start with a versioned build, a change summary and last-known-good deployment. Replay a synthetic feed with duplicate order rows, out-of-order shipment events and a missing column. Check accepted, rejected and pending counts against the expected totals.

1. Assign a watch owner. Release to one consenting pilot workspace and observe one normal feed cycle. Compare failure rates to the preceding five equivalent cycles.
2. Stop if reconciled totals disagree, queue age grows across two polls, or the failed-row rate rises by 2 percentage points. Switch the importer to the last good version and preserve the checkpoint before replaying.
3. Expand only after the Engineering Lead reviews the watch log and Product signs off on visible behavior. Close with the build, cohort, observations and rollback state.
