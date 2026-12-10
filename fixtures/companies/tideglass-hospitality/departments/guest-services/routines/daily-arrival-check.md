---
type: routine
status: active
owner: front-desk-lead
updated: 2026-12-10
department: guest-services
role: front-desk-lead
engine: built-in
runner: codex-cli
trigger:
  schedule: "0 15 * * *"
output:
  commit: false
---

# Daily Arrival Check

Draft today’s arrivals summary with room-type counts, held-room conflicts and missing arrival confirmations. For every exception name the duty owner and next contact time in the restricted system. Flag if the channel inventory or room board is unavailable.
