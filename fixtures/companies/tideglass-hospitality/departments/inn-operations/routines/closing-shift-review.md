---
type: routine
status: active
owner: duty-manager
updated: 2026-12-10
department: inn-operations
role: duty-manager
engine: built-in
runner: codex-cli
trigger:
  schedule: "0 3 * * *"
output:
  commit: false
---

# Closing Shift Review

Draft the closing handoff from the shift board and booking inventory. Separate imminent late arrivals, unresolved holds and ledger discrepancies. Read back time-sensitive commitments with the incoming lead. Keep guest details out of the aggregate summary.
