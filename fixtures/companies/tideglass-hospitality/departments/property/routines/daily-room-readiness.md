---
type: routine
status: active
owner: housekeeping-lead
updated: 2026-12-10
department: property
role: housekeeping-lead
engine: built-in
runner: codex-cli
trigger:
  schedule: "0 18 * * *"
output:
  commit: false
---

# Daily Room Readiness Review

Compare departures, verified rooms, and room holds ahead of check-in. Flag turnover likely to miss its promised ready time. Send the duty lead a draft count and list the next inspection owner and time for each restricted room entry.
