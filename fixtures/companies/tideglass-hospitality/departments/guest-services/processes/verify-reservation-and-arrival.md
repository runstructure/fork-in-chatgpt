---
type: process
status: active
owner: front-desk-lead
updated: 2026-12-10
department: guest-services
capability: verify-reservation-and-arrival
role: front-desk-lead
voice: company
inputs:
  - id: arrival-list
    type: brief
    required: true
stages:
  - id: prepare
    role: front-desk-lead
    outcome: "Prepare the arrival plan with evidence and exceptions."
    inputs: [arrival-list]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked arrival plan and the authority\u2019s decision."
    outputs: [arrival-plan]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: arrival-plan
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "Each arrival has the booked room type, verified room status, arrival time or follow-up and an assigned duty contact."
    checker: duty-manager
gates:
  - id: decision
    authority: front-desk-lead
    at: decide
completion:
  evidence: [arrival-plan, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/verify-reservation-and-arrival-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Verify Reservation and Arrival

Review the next day’s arrivals across direct and booking channels. Match dates, room type, party size and accepted requests in the property system. Confirm after-hours arrivals and accessibility requests privately.

1. Assign rooms against the sold room type and housekeeping’s status. If requests conflict or the promised room is held, ask the duty manager for a plan before messaging the guest.
2. Share check-in times, directions and the duty contact in the booking channel. Give late-arrival instructions via the approved private method after reservation verification.
3. At handoff, list exceptions with deadlines and owners in the restricted property system and reconcile arrivals against verified ready inventory.
