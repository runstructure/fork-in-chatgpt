---
type: process
status: active
owner: account-lead
updated: 2026-12-10
department: commercial
capability: qualify-order-workflow
role: account-lead
voice: company
inputs:
  - id: discovery-notes
    type: brief
    required: true
stages:
  - id: prepare
    role: account-lead
    outcome: "Prepare the qualification brief with evidence and exceptions."
    inputs: [discovery-notes]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked qualification brief and the authority\u2019s decision."
    outputs: [qualification-brief]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: qualification-brief
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "The brief names one supported source, a champion, data access, and a measurable pilot outcome."
    checker: success-lead
gates:
  - id: decision
    authority: account-lead
    at: decide
completion:
  evidence: [qualification-brief, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/qualify-order-workflow-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Qualify an Order Workflow

Start after first discovery. Ask the buyer to describe a single recent exception from arrival to resolution. Record the source, approximate weekly volume, owning team, and current cost in time or rework.

1. Request a redacted export shape and identify who can grant access. Confirm that a regional operator can sponsor a pilot within 30 days.
2. Mark **qualified** when a supported feed and a named champion are available and a first test can compare against a baseline. Mark **hold** with a follow-up date when access or timing is unresolved. Decline if the buyer requires autonomous posting to its order system as a launch condition.
3. Customer Success reviews implementation fit before the Account Lead records the decision in the restricted opportunity tracker.

A fictional distributor with one CSV feed and a two-day exception backlog can qualify if it commits a warehouse lead and supplies a baseline.
