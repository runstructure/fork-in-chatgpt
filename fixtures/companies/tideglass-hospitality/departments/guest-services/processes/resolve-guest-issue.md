---
type: process
status: active
owner: front-desk-lead
updated: 2026-12-10
department: guest-services
capability: resolve-guest-issue
role: front-desk-lead
voice: company
inputs:
  - id: guest-issue
    type: brief
    required: true
stages:
  - id: prepare
    role: front-desk-lead
    outcome: "Prepare the recovery decision with evidence and exceptions."
    inputs: [guest-issue]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked recovery decision and the authority\u2019s decision."
    outputs: [recovery-decision]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: recovery-decision
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "The response includes verified options, compensation approval where required, and a guest follow-up time."
    checker: housekeeping-lead
gates:
  - id: decision
    authority: duty-manager
    at: decide
completion:
  evidence: [recovery-decision, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/resolve-guest-issue-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Resolve an In-Stay Issue

Record the issue privately, ask what the guest needs now, and state when the team will follow up. The duty manager takes over immediately if a room is unusable or there is an urgent safety concern.

1. Verify the repair estimate and any replacement room before offering it. The duty manager can approve up to one night’s room charge for a failed room promise. Refer larger exceptions to the innkeeper.
2. Offer the available choices and get the guest’s agreement before moving a reservation or charging a difference. Give the new room and key instructions privately.
3. Follow up by the promised time, confirm the resolution, and close only with the guest’s acknowledgement or a documented contact attempt. Carry unfinished items into the shift handoff.
