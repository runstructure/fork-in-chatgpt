---
type: process
status: active
owner: product-lead
updated: 2026-12-10
department: product
capability: shape-exception-work
role: product-lead
voice: company
inputs:
  - id: feedback-batch
    type: brief
    required: true
stages:
  - id: prepare
    role: product-lead
    outcome: "Prepare the decision brief with evidence and exceptions."
    inputs: [feedback-batch]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked decision brief and the authority\u2019s decision."
    outputs: [decision-brief]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: decision-brief
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "The baseline, repeated failure mode, measurable target, and deferred alternatives are recorded."
    checker: success-lead
gates:
  - id: decision
    authority: product-lead
    at: decide
completion:
  evidence: [decision-brief, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/shape-exception-work-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Shape Exception Workflow Work

Bring anonymized feedback into the weekly shaping review. Group observations by failed operator decision, such as a shipment exception with no obvious assignee. Preserve the current workaround and the number of affected accounts.

1. Shape work when at least two accounts show the same failure, or when one verified failure can produce incorrect order state. Otherwise record a question and the next evidence-gathering date.
2. Write the baseline, target and instrumentation. Sketch the smallest reversible change and a fallback. Ask Customer Success to verify the interpretation with an operator.
3. Publish the decision, priority and scope. Route integrity failures to incident triage even if the product decision is still open.
