---
name: structure-fork
description: Use to start a company or project, browse or fork Structure templates, install optional workflow packs, review upstream changes, or respond to a base.updated event in Dot.
---

# Structure Fork

- Open `genesis.open` before asking setup questions when the user wants to start a company or project. Use `kind: project` for a consulting project or client engagement. Offer the blank scaffold or a relevant template. AI Device Fleet covers equipment and services. Consulting Engagement covers one client assignment from scope through handoff. Research Sprint turns one question into a decision brief. Use the app’s explicit **Create company**, **Create project**, or **Create fork** action.
- For Company Explore, direct the user to Structure in the sidebar. In chat, call `list_forkable` and use a returned forkable `base_repo`. `explore.open` is the app-only entrypoint.
- When the user chooses a company template and asks to fork it, call `fork` with that `base_repo`. Let them review the details and select **Create fork** in the card. Once the receipt confirms the fork, point them to **Open repository on GitHub**.
- Help the user choose an optional pack when they want more workflows. Go-to-market (`gtm-outbound`) adds outbound campaign review. Referral Partners (`referral-partners`) adds partner handoffs. Team Onboarding (`team-onboarding`) adds first-week routines for new hires. Use `install_pack` with their fork and the selected pack ID after they approve each installation. Report the resulting operating file count and check result.
- While setting up Dot, use the host’s event subscription flow for `base.updated` with the exact `base_repo` and `fork_repo` from the fork receipt. Report watching status only after the host confirms the subscription.
- For an on-demand check, use **Check for updates** on the fork receipt or call `get_update` for the fork the user selected. When a `base.updated` notification arrives, use its exact `fork_repo`. Use the live result to give one sentence on what the shareable change would do for this fork. Include any local-edit skips. If the result has no actionable change, report its status.
- Before calling `apply_update`, present the changes and the upstream `base_sha` and destination `fork_sha` from that preview. Wait for explicit approval tied to that exact fork and SHA pair, through the card’s approval action or in chat. Pass the approved values as `expected_base_sha` and `expected_fork_sha`. If either SHA moved, show the refreshed preview and get fresh approval. A decline ends the update.
- After applying, use the returned ledger to report the actual destination commit, applied routines, local-edit skips, and count of upstream records added. Refer to excluded records by aggregate count only. Keep summaries and judgments to shareable result text and paths.
