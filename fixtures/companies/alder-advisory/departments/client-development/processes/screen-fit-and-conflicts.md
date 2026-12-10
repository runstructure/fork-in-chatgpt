---
type: process
status: active
owner: managing-partner
updated: 2026-12-10
department: client-development
capability: screen-fit-and-conflicts
role: managing-partner
voice: company
inputs:
  - id: inquiry
    type: brief
    required: true
stages:
  - id: prepare
    role: managing-partner
    outcome: "Prepare the fit decision with evidence and exceptions."
    inputs: [inquiry]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked fit decision and the authority\u2019s decision."
    outputs: [fit-decision]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: fit-decision
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "Sponsor authority, decision date, staffing and any conflict disposition are confirmed."
    checker: practice-manager
gates:
  - id: decision
    authority: managing-partner
    at: decide
completion:
  evidence: [fit-decision, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/screen-fit-and-conflicts-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Screen Engagement Fit and Conflicts

At first inquiry identify the contracting entity, decision sponsor, decision date, and decision the sponsor can actually make. Ask what measure would move and which evidence the client can supply.

1. Run the approved restricted conflict register check for the entity, its parent, and materially involved parties. A possible conflict goes to the Managing Partner for documented resolution before receiving client data or making an offer.
2. Advance when the sponsor can provide evidence access, accept a defined decision, and make time for a readout. Hold for a named missing fact with a date. Decline if the proposed outcome depends on undisclosed advocacy or unavailable evidence.
3. The Practice Manager verifies capacity. Keep the signed disposition in the inquiry workspace and send only the disposition and next step to the assigned team.
