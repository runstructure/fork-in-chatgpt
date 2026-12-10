---
type: skill
status: active
owner: engineering-lead
updated: 2026-12-10
name: build-order-replay
description: "Create an order-import replay with expected reconciliation totals."
---

# Build a Synthetic Order Replay

Create fictional purchase orders with integer quantities and stable, synthetic identifiers. Include duplicate delivery, a late shipment, and a malformed row. Supply expected accepted, rejected and pending totals plus final state. Re-run against an empty workspace and after replay to establish idempotence.
