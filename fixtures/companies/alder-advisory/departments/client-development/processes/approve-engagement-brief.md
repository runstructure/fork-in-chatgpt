---
type: process
status: active
owner: managing-partner
updated: 2026-12-10
department: client-development
capability: approve-engagement-brief
role: managing-partner
voice: company
inputs:
  - id: qualified-inquiry
    type: brief
    required: true
stages:
  - id: prepare
    role: managing-partner
    outcome: "Prepare the contract brief with evidence and exceptions."
    inputs: [qualified-inquiry]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked contract brief and the authority\u2019s decision."
    outputs: [contract-brief]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: contract-brief
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "The offer contains the decision, evidence obligations, exclusions, price basis, acceptance and change authority."
    checker: engagement-lead
gates:
  - id: decision
    authority: managing-partner
    at: decide
completion:
  evidence: [contract-brief, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/approve-engagement-brief-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Approve an Engagement Brief

Draft the offer around one decision. State what the sponsor receives, how acceptance works, and the interview and data access needed by each milestone.

1. Put scope boundaries, assumptions, named roles, fee structure and cancellation terms on the same version. Estimate staff days and reserve the proposed dates.
2. The Managing Partner can approve at target margin with evidence access confirmed. If estimated contribution margin is below 30% or the client asks for decision authority beyond its sponsor, revise or record the signed exception before sending.
3. Confirm both signatures against the version in the restricted workspace. Brief the Engagement Lead on open assumptions and hold kickoff until the sponsor’s evidence owner is assigned.
