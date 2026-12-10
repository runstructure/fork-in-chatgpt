---
type: process
status: active
owner: success-lead
updated: 2026-12-10
department: customer-success
capability: review-renewal-risk
role: success-lead
voice: company
inputs:
  - id: account-health
    type: brief
    required: true
stages:
  - id: prepare
    role: success-lead
    outcome: "Prepare the retention plan with evidence and exceptions."
    inputs: [account-health]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked retention plan and the authority\u2019s decision."
    outputs: [retention-plan]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: retention-plan
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "Usage evidence, champion status, the decision date and a dated next action support the risk call."
    checker: account-lead
gates:
  - id: decision
    authority: success-lead
    at: decide
completion:
  evidence: [retention-plan, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/review-renewal-risk-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Review Renewal Risk

At 90 days before renewal, review the last four weeks of completed reconciliations, open support risks and the customer’s stated outcome. Schedule time with the champion.

1. Mark **at risk** if no reconciliation completed in 14 days, a material issue has no resolution date, or the sponsor has left. Assign a recovery owner and a customer check-in.
2. Mark **on track** when the source remains healthy and the sponsor can point to a verified outcome. Document the result in the renewal brief and hand commercial terms to the Account Lead.
3. Revisit each open risk weekly. Escalate scope requests to Product with impact evidence and no promised delivery date.
