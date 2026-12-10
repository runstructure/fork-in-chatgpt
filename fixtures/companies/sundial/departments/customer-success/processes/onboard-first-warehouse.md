---
type: process
status: active
owner: success-lead
updated: 2026-12-10
department: customer-success
capability: onboard-first-warehouse
role: success-lead
voice: company
inputs:
  - id: pilot-handoff
    type: brief
    required: true
stages:
  - id: prepare
    role: success-lead
    outcome: "Prepare the activation record with evidence and exceptions."
    inputs: [pilot-handoff]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked activation record and the authority\u2019s decision."
    outputs: [activation-record]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: activation-record
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "The customer champion confirms a reconciled sample, operator training, and an agreed escalation route."
    checker: engineering-lead
gates:
  - id: decision
    authority: success-lead
    at: decide
completion:
  evidence: [activation-record, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/onboard-first-warehouse-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Onboard the First Warehouse

At kickoff, confirm order and shipment ownership, mutually useful office hours, data handling and the acceptance exercise. Keep client artifacts in the account workspace.

1. Obtain approved feed access and validate the schema on a synthetic or redacted sample. Compare the first real reconciliation against the customer’s control total with its champion.
2. Train a frontline operator on the exception queue and have them demonstrate assigning and resolving an item. If the control total differs, delay activation and route the discrepancy to Engineering.
3. Declare live once the representative sample balances, an operator can complete the workflow, and the champion accepts the support path. Set a two-week review.
