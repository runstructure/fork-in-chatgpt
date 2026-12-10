---
type: process
status: active
owner: duty-manager
updated: 2026-12-10
department: inn-operations
capability: reconcile-room-inventory
role: duty-manager
voice: company
inputs:
  - id: availability-snapshot
    type: brief
    required: true
stages:
  - id: prepare
    role: duty-manager
    outcome: "Prepare the inventory decision with evidence and exceptions."
    inputs: [availability-snapshot]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked inventory decision and the authority\u2019s decision."
    outputs: [inventory-decision]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: inventory-decision
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "Sellable counts match verified room holds and committed reservations across the property system and sales channels."
    checker: front-desk-lead
gates:
  - id: decision
    authority: duty-manager
    at: decide
completion:
  evidence: [inventory-decision, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/reconcile-room-inventory-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Reconcile Room Inventory

Review the next fourteen nights by room type. Compare booked nights, holds and channel availability against the property system. Recheck high-occupancy dates at the end of the shift.

1. If any channel sells more rooms than the property system shows, pause sales for that room type and date until counts match. Keep existing bookings visible and investigate duplicate or delayed messages.
2. Escalate any overbooking to the innkeeper with verified local alternatives, cost and guest-contact plan. The duty manager records the decision and assigns the call.
3. Reopen sales only after confirming both the inventory and the channel’s acknowledgement. Record the timestamp and next recheck.
