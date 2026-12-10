---
type: routine
status: active
owner: engineering-lead
updated: 2026-12-10
department: engineering
role: engineering-lead
engine: built-in
runner: codex-cli
trigger:
  schedule: "30 15 * * 1-5"
output:
  commit: false
---

# Weekday Feed Health

Compare accepted, rejected and pending import counts with the approved baseline. Call out queue age and any unexplained count difference. If the threshold in the rollout process is crossed, notify the watch owner for a containment decision. Draft a timestamped internal summary.
