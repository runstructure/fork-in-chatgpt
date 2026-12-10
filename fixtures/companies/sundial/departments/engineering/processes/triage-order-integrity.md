---
type: process
status: active
owner: engineering-lead
updated: 2026-12-10
department: engineering
capability: triage-order-integrity
role: engineering-lead
voice: company
inputs:
  - id: incident-signal
    type: brief
    required: true
stages:
  - id: prepare
    role: engineering-lead
    outcome: "Prepare the incident decision with evidence and exceptions."
    inputs: [incident-signal]
  - id: decide
    needs: [prepare]
    outcome: "Record the checked incident decision and the authority\u2019s decision."
    outputs: [incident-decision]
    checks: [evidence-check]
    gates: [decision]
outputs:
  - id: incident-decision
    type: artifact
    required: true
checks:
  - id: evidence-check
    predicate: "The affected cohort, containment, communication owner, and restoration verification are documented."
    checker: success-lead
gates:
  - id: decision
    authority: engineering-lead
    at: decide
completion:
  evidence: [incident-decision, evidence-check, decision]
  postconditions:
    - Every exception has a named owner and a review date.
improvement:
  output: memory/checkpoints/triage-order-integrity-process-report.md
  decision: Propose a change when the same decision rule fails twice in a review cycle.
---

# Triage an Order Integrity Incident

Treat an unexplained overwrite, duplicate write or cross-workspace visibility report as urgent. The on-call engineer records onset, affected surface and decision time, appoints an incident lead, and pauses the smallest affected writer.

1. Compare source and destination counts using restricted aggregate queries. Retain the import checkpoint. Keep examples and customer identifiers in the restricted incident workspace.
2. Customer Success prepares a status note with confirmed effects, present action, and next update time. The incident lead approves before distribution.
3. Restore in one cohort after a synthetic replay and a clean reconciliation. Leave a named owner for affected-account follow-up and schedule a review within two business days.
