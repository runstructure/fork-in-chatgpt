---
type: process
status: active
owner: practice-manager
updated: 2026-12-10
department: practice-operations
capability: close-engagement
role: practice-manager
voice: company
inputs:
  - id: accepted-delivery
    type: brief
    required: true
stages:
  - id: prepare
    role: practice-manager
    outcome: "Prepare the closeout record with evidence and exceptions."
    inputs: [accepted-delivery]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked closeout record and the authority\u2019s decision."
    outputs: [closeout-record]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: closeout-record
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "Acceptance, client handoff, restricted retention decision, and unresolved commitments have owners."
    checker: engagement-lead
gates:
  - id: decision
    authority: practice-manager
    at: decide
completion:
  evidence: [closeout-record, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/close-engagement-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Close an Engagement

Within five business days of the readout, confirm acceptance, issue the handoff and reconcile fees and hours with the signed brief. Meet the sponsor’s implementation owner to confirm the first action and review date.

1. Close when deliverables are accepted and each open item has an owner and date. Escalate disputed acceptance, balances or absent ownership to the Managing Partner.
2. Review permissions and apply the agreed retention instructions in the restricted workspace. Log exceptions by owner and date.
3. Extract a reusable method only with approval and after removing names, amounts, identifiers and distinctive client context. Keep the sanitized method separate from engagement evidence.
