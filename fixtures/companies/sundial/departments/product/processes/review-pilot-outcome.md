---
type: process
status: active
owner: product-lead
updated: 2026-12-10
department: product
capability: review-pilot-outcome
role: product-lead
voice: company
inputs:
  - id: pilot-results
    type: brief
    required: true
stages:
  - id: prepare
    role: product-lead
    outcome: "Prepare the pilot decision with evidence and exceptions."
    inputs: [pilot-results]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked pilot decision and the authority\u2019s decision."
    outputs: [pilot-decision]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: pilot-decision
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "Results include sample size, the workflow metric, the agreed guardrails, and an explicit continue or stop decision."
    checker: engineering-lead
gates:
  - id: decision
    authority: product-lead
    at: decide
completion:
  evidence: [pilot-decision, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/review-pilot-outcome-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Review a Feature Pilot

Before the pilot begins, agree with the customer champion on sample size, review date and who can turn the feature off. Log the baseline and observe at least one representative busy-day workflow.

1. Compare like-for-like orders and account for changes in feed volume. Report the denominator and unresolved failures beside the median time.
2. Expand when the agreed target holds, frontline operators can explain the new behavior, and reconciliation tests show zero unexplained differences. Extend at most one week if the sample is too small and the customer agrees.
3. Pause for any unexplained change to order state. Record who will verify the rollback and what evidence would reopen the pilot.
