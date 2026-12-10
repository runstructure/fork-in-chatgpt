---
type: process
status: active
owner: engagement-lead
updated: 2026-12-10
department: advisory
capability: review-recommendation
role: engagement-lead
voice: company
inputs:
  - id: evidence-brief
    type: brief
    required: true
stages:
  - id: prepare
    role: engagement-lead
    outcome: "Prepare the recommendation memo with evidence and exceptions."
    inputs: [evidence-brief]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked recommendation memo and the authority\u2019s decision."
    outputs: [recommendation-memo]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: recommendation-memo
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "Material claims are sourced, alternatives compare on the same measure, and the next action has an owner and date."
    checker: review-partner
gates:
  - id: decision
    authority: review-partner
    at: decide
completion:
  evidence: [recommendation-memo, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/review-recommendation-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Review a Client Recommendation

Write the recommendation in one sentence and show the next best alternative and status quo on the same metric. Separate observations, estimates and assumptions. Summarize downside, a reversal condition and the smallest first action.

1. Give a Review Partner who did not author the memo access to the evidence. The reviewer checks the arithmetic and samples the sources behind the decision-critical claims.
2. Return for revision when a critical claim cannot be traced, the sponsor lacks authority, or the recommendation changes under a plausible range without saying so. If uncertainty is decisive, recommend a bounded pilot or further evidence with a date.
3. Log the review decision and approved version before the sponsor readout. Capture the sponsor’s ruling, owner and first action in the decision log.
