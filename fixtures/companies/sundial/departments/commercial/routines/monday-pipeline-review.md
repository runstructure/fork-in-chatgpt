---
type: routine
status: active
owner: account-lead
updated: 2026-12-10
department: commercial
role: account-lead
engine: built-in
runner: codex-cli
trigger:
  schedule: "0 16 * * 1"
output:
  commit: false
---

# Monday Pipeline Review

Prepare a draft for the commercial lead from the restricted tracker. List counts by qualification state, pilots due to decide inside 14 days and open commitments awaiting approval. For each exception name the internal owner and date. Flag stale or unavailable source data and leave the draft for review.
