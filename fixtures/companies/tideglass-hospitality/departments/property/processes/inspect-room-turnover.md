---
type: process
status: active
owner: housekeeping-lead
updated: 2026-12-10
department: property
capability: inspect-room-turnover
role: housekeeping-lead
voice: company
inputs:
  - id: departure-board
    type: brief
    required: true
stages:
  - id: prepare
    role: housekeeping-lead
    outcome: "Prepare the room release with evidence and exceptions."
    inputs: [departure-board]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked room release and the authority\u2019s decision."
    outputs: [room-release]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: room-release
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "A second person verifies the room status or the duty manager records the reason the room remains held."
    checker: room-attendant
gates:
  - id: decision
    authority: housekeeping-lead
    at: decide
completion:
  evidence: [room-release, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/inspect-room-turnover-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Inspect and Release a Turnover

After a confirmed departure, assign the room for service and record any lost property in the restricted log. The attendant checks bed and bath condition, heat, lighting, supplies, and the door’s normal operation.

1. Separate quick corrections from defects that prevent release. Hold a room for a failed door latch, unreliable hot water, or an unresolved sanitation issue. Notify the duty manager if an arrival is at risk.
2. The Housekeeping Lead verifies the checklist and changes status to **ready** in the property system only after corrections are confirmed. For maintenance holds, follow the out-of-service process.
3. Give the front desk the room status and time. If the expected ready time changes by more than 20 minutes, alert the desk with the new estimate.
