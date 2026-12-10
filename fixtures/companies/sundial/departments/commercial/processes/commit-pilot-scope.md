---
type: process
status: active
owner: account-lead
updated: 2026-12-10
department: commercial
capability: commit-pilot-scope
role: account-lead
voice: company
inputs:
  - id: qualified-opportunity
    type: brief
    required: true
stages:
  - id: prepare
    role: account-lead
    outcome: "Prepare the pilot handoff with evidence and exceptions."
    inputs: [qualified-opportunity]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked pilot handoff and the authority\u2019s decision."
    outputs: [pilot-handoff]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: pilot-handoff
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "Included work, acceptance measures, exclusions, data retention and all commercial exceptions are explicit."
    checker: success-lead
gates:
  - id: decision
    authority: owner
    at: decide
completion:
  evidence: [pilot-handoff, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/commit-pilot-scope-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Commit Pilot Scope

Use the qualification brief to draft a one-warehouse pilot with one feed, a named customer champion, an implementation owner, and a decision date. Include a baseline and the first acceptance exercise in the order form.

1. Have Customer Success reserve onboarding capacity. Have Engineering estimate any requested connector work before it enters the offer.
2. Route custom connectors, data terms, and discounts above 10% to the owner. Use standard terms only after the owner has approved the price card and pilot scope.
3. After both parties approve, pass the agreed scope and open assumptions to the Success Lead. Book kickoff and archive the accepted version in the restricted workspace. Park unsigned changes for a new review.
