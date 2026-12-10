---
type: process
status: active
owner: engagement-lead
updated: 2026-12-10
department: advisory
capability: charter-the-decision
role: engagement-lead
voice: company
inputs:
  - id: contract-brief
    type: brief
    required: true
stages:
  - id: prepare
    role: engagement-lead
    outcome: "Prepare the decision charter with evidence and exceptions."
    inputs: [contract-brief]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked decision charter and the authority\u2019s decision."
    outputs: [decision-charter]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: decision-charter
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "The sponsor confirmed the decision, measure, alternatives for comparison, evidence access and decision date."
    checker: managing-partner
gates:
  - id: decision
    authority: engagement-lead
    at: decide
completion:
  evidence: [decision-charter, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/charter-the-decision-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Charter the Sponsor Decision

During kickoff turn the scope into one question with a verb and a date. Ask the sponsor to name who decides, which alternatives are credible, and what metric or constraint would change the call.

1. Record the baseline and its source. Identify the required evidence, owner, access dates, and confidentiality rules. Confirm the readout on the sponsor’s calendar.
2. If the decision or evidence commitments differ materially from the signed brief, pause the affected work and open a scope change. Continue independent work within the original brief.
3. File the sponsor’s acknowledgement in the restricted workspace and give reviewers the decision charter before evidence synthesis begins.
