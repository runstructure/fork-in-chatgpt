---
type: process
status: active
owner: duty-manager
updated: 2026-12-10
department: inn-operations
capability: handoff-duty-shift
role: duty-manager
voice: company
inputs:
  - id: shift-close
    type: brief
    required: true
stages:
  - id: prepare
    role: duty-manager
    outcome: "Prepare the handoff note with evidence and exceptions."
    inputs: [shift-close]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked handoff note and the authority\u2019s decision."
    outputs: [handoff-note]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: handoff-note
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "Every unresolved guest request, room hold or money discrepancy has an accepting owner and a deadline."
    checker: front-desk-lead
gates:
  - id: decision
    authority: duty-manager
    at: decide
completion:
  evidence: [handoff-note, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/handoff-duty-shift-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Hand Off the Duty Shift

Finish the shift with outstanding requests, tomorrow’s arrival exceptions, held rooms and unresolved payment discrepancies in the restricted property system. Use booking IDs only where the oncoming shift needs them.

1. Confirm the next duty lead can act on every timed commitment. Flag guest moves, unsolved defects and payment exceptions first.
2. For a payment discrepancy, preserve the transaction reference and contact the duty manager. Record the approved next step in the restricted ledger.
3. Have the incoming lead acknowledge ownership. If incoming cover is late, contact the innkeeper and stay responsible for imminent commitments until coverage is assigned.
