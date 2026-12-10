---
type: process
status: active
owner: housekeeping-lead
updated: 2026-12-10
department: property
capability: return-held-room
role: housekeeping-lead
voice: company
inputs:
  - id: room-defect
    type: brief
    required: true
stages:
  - id: prepare
    role: housekeeping-lead
    outcome: "Prepare the return to inventory with evidence and exceptions."
    inputs: [room-defect]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked return to inventory and the authority\u2019s decision."
    outputs: [return-to-inventory]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: return-to-inventory
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "Maintenance evidence and housekeeping verification both support the room returning to inventory."
    checker: front-desk-lead
gates:
  - id: decision
    authority: duty-manager
    at: decide
completion:
  evidence: [return-to-inventory, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/return-held-room-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Return an Out-of-Service Room

When a room defect prevents release, place the room out of service in the property system and remove it from sellable inventory. Record the problem, expected review time and assigned vendor or staff member.

1. The duty manager decides whether to move an existing assignment. Front Desk checks downstream booking channels after the hold posts.
2. After the repair, the Housekeeping Lead verifies the original problem is resolved using the turnover checklist and records when it was tested.
3. The duty manager may reopen the inventory after both maintenance and housekeeping clear it. Front Desk confirms the updated room count across channels and records any remaining reservation risk.
