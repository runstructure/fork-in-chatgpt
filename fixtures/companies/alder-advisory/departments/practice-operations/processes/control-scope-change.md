---
type: process
status: active
owner: practice-manager
updated: 2026-12-10
department: practice-operations
capability: control-scope-change
role: practice-manager
voice: company
inputs:
  - id: change-request
    type: brief
    required: true
stages:
  - id: prepare
    role: practice-manager
    outcome: "Prepare the change decision with evidence and exceptions."
    inputs: [change-request]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked change decision and the authority\u2019s decision."
    outputs: [change-decision]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: change-decision
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "Scope impact, objective, price, decision date and client signature are attached to the approved work."
    checker: engagement-lead
gates:
  - id: decision
    authority: managing-partner
    at: decide
completion:
  evidence: [change-decision, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/control-scope-change-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Control an Engagement Scope Change

Log changes when a request adds a deliverable, shifts a decision milestone, or consumes more than one unallocated consulting day. Record who requested it and which agreed outcome it changes.

1. Offer the sponsor a bounded choice. Swap an equal-sized item, defer it to a separate decision, or price the additional work with an updated schedule.
2. The Managing Partner approves commercial changes. Get the sponsor’s signed approval before starting changed work. Record the effective version and any deadlines that move.
3. Update the staffing plan and decision charter. If the request is declined, confirm the original scope and keep a dated record of the decision.
