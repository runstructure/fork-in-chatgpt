// Fictional snapshots of a populated Consulting Engagement workspace.
const canon = `---
type: canon
standing: active
owner: owner
updated: 2026-12-10
---`;

export const engagementWorkspace = "Fernport order exceptions pilot";

export const engagementBrief = {
  path: "engagement/brief.md",
  markdown: `${canon}
# Engagement brief

## Outcome
Choose a one-warehouse pilot that gives every order exception a named owner.

## Decision owner
Mira Chen, operations sponsor, approves scope changes and accepts the pilot recommendation.

## In scope
Map order exception routing in one warehouse and compare two options using fictional sample cases.

## Out of scope
Changing production systems or rolling the pilot out to other warehouses.

## Deliverable
Review a pilot recommendation with Mira at the end of week two. Use the acceptance criteria in deliverables/recommendation.md.

## Confirm at kickoff
Confirm the approved evidence location and set the first review date with Mira.
`,
};

export const engagementConventions = {
  path: "conventions.md",
  markdown: `${canon}
# Working conventions

## Working cadence
The engagement lead and warehouse lead meet twice a week. Capture decisions and approved evidence references in the workspace.

## Evidence handling
Keep raw interviews and client identifiers in the approved client system. The workspace holds approved evidence references.
`,
};

export const engagementChangeControl = {
  path: "engagement/change-control.md",
  markdown: `${canon}
# Scope changes

## Escalation
Send Mira the impact on timing, cost, and evidence. Record her decision in the brief before committing to the change.
`,
};

export const recommendationCriteria = {
  path: "deliverables/recommendation.md",
  markdown: `${canon}
# Recommendation acceptance criteria

## Decision and owner
State the decision requested and who can approve it.

## Options and tradeoffs
Compare two options and explain the tradeoffs for the pilot.

## Early signal
Define a measurable first-week indicator of improved routing.

## Evidence references
Cite approved evidence and identify a gap that could change the decision.
`,
};

const firstDraft = `# Pilot recommendation draft

## Decision and owner
Ask Mira Chen to approve a shared queue for the one-warehouse pilot.

## Options and tradeoffs
A shared queue makes ownership visible but requires a daily triage owner. A rotating inbox owner needs less setup but leaves handoffs in email.

## Evidence references
FERN-01 is an approved synthetic exception replay. It covers day shifts only, so overnight routing could change the recommendation.
`;

export const recommendationDraft = {
  path: "deliverables/recommendation-draft.md",
  revisions: {
    "first-draft": firstDraft,
    revised: `${firstDraft}
## Early signal
By the end of week one, route at least five of six simulated exceptions to a named owner within one business day.
`,
  },
};
