import type { ForkBase } from "../fork/bases.ts";

type TemplateRepo = Extract<ForkBase, { start: "template" }>["repo"];

type TemplateSample = {
  kind: "Role" | "Process" | "Routine" | "Skill" | "Working document";
  title: string;
  path: string;
  summary: string;
};

// Reviewed summaries of shareable files in the catalog's seed revisions.
export const templateSamples: Readonly<Record<TemplateRepo, readonly TemplateSample[]>> = {
  "runstructure/bright-smile-dental": [
    {
      kind: "Process",
      title: "New Client Onboarding",
      path: "departments/clients/processes/new-client-onboarding.md",
      summary: "Send the intake packet within two hours of booking, check insurance 48 hours before the first visit, confirm the client’s reminder preference at check-in, and send a three-bullet recap within 24 hours.",
    },
    {
      kind: "Role",
      title: "Front Desk Lead",
      path: "roles/front-desk-lead/ROLE.md",
      summary: "Own check-in, schedule coordination, recall booking at checkout, and daily appointment confirmations.",
    },
    {
      kind: "Routine",
      title: "Weekly Client Update",
      path: "routines/weekly-client-update.md",
      summary: "Every Friday, review the past week’s active onboarding and care plans. Summarize three milestones and give the next appointment or action, its owner, and its due date.",
    },
  ],
  "runstructure/sundial": [
    {
      kind: "Process",
      title: "Onboard the First Warehouse",
      path: "departments/customer-success/processes/onboard-first-warehouse.md",
      summary: "Verify the order feed against the customer’s control total and have a frontline operator demonstrate how they resolve an exception. Hold activation and bring in Engineering if the totals differ.",
    },
    {
      kind: "Role",
      title: "Customer Success Lead",
      path: "roles/success-lead/ROLE.md",
      summary: "Own kickoff, first reconciliation, adoption, and renewal readiness. Hold go-live when a discrepancy is open or the customer has no accountable owner.",
    },
    {
      kind: "Routine",
      title: "Weekday Feed Health",
      path: "departments/engineering/routines/weekday-feed-health.md",
      summary: "Compare accepted, rejected, and pending imports with the approved baseline. Call out aging queues and unexplained differences, then notify the watch owner when the rollout threshold is crossed.",
    },
  ],
  "runstructure/alder-advisory": [
    {
      kind: "Process",
      title: "Charter the Sponsor Decision",
      path: "departments/advisory/processes/charter-the-decision.md",
      summary: "Turn the kickoff scope into a single dated decision. Agree on who decides, which alternatives are credible, and what evidence would change the call before synthesis starts.",
    },
    {
      kind: "Role",
      title: "Engagement Lead",
      path: "roles/engagement-lead/ROLE.md",
      summary: "Own the decision charter, evidence plan, synthesis, and sponsor readout. Log material scope changes with Practice Operations and get the Review Partner’s decision before sharing with the client.",
    },
    {
      kind: "Skill",
      title: "Audit the Evidence Chain",
      path: "skills/audit-evidence-chain/SKILL.md",
      summary: "Label decision-critical claims as observations, estimates, or hypotheses. Recalculate a pivotal number and flag unsupported claims with the evidence needed to clear them.",
    },
  ],
  "runstructure/tideglass-hospitality": [
    {
      kind: "Process",
      title: "Inspect and Release a Turnover",
      path: "departments/property/processes/inspect-room-turnover.md",
      summary: "Check the room after checkout, hold it for defects that prevent release, and let the Housekeeping Lead mark it ready after verification. Update the front desk when the estimated ready time slips.",
    },
    {
      kind: "Role",
      title: "Duty Manager",
      path: "roles/duty-manager/ROLE.md",
      summary: "Own room availability, shift coverage, holds, and guest recovery. Escalate larger exceptions to the innkeeper and confirm who takes over each open action.",
    },
    {
      kind: "Routine",
      title: "Daily Arrival Check",
      path: "departments/guest-services/routines/daily-arrival-check.md",
      summary: "Summarize arrivals by room type, held-room conflicts, and missing confirmations. Give every exception an owner and a next contact time.",
    },
  ],
  "runstructure/ai-device-fleet": [
    {
      kind: "Working document",
      title: "Device Inventory",
      path: "machines/inventory.md",
      summary: "Record who looks after each device, what it runs, and its last verification. A shared build runner’s check covers both a representative build and retrieval of its artifacts.",
    },
    {
      kind: "Process",
      title: "Fleet Maintenance",
      path: "operations/maintenance.md",
      summary: "Check which services and active jobs are affected, record how to roll back, and ask the owner before interrupting a shared service. Verify on one device before widening the rollout.",
    },
    {
      kind: "Skill",
      title: "Plan Fleet Maintenance",
      path: "skills/plan-fleet-maintenance/SKILL.md",
      summary: "Use the inventory and service registry to draft one maintenance change at a time, including who is affected, how to verify it, and how to restore service.",
    },
  ],
  "runstructure/consulting-engagement": [
    {
      kind: "Working document",
      title: "Engagement Brief",
      path: "engagement/brief.md",
      summary: "Name the sponsor and decision owner, define scope and boundaries, and give each deliverable a reviewer, acceptance checks, and a due date before committing to delivery.",
    },
    {
      kind: "Process",
      title: "Scope Changes",
      path: "engagement/change-control.md",
      summary: "Explain the request’s effect on timing, cost, evidence, and deliverables. Ask the sponsor to approve, trade, or defer it, then update the brief before committing work.",
    },
    {
      kind: "Skill",
      title: "Prepare Sponsor Review",
      path: "skills/prepare-sponsor-review/SKILL.md",
      summary: "Summarize completed work, decisions the sponsor needs to make, and evidence that could change the recommendation. Route the draft to the engagement lead before sharing.",
    },
  ],
  "runstructure/research-sprint": [
    {
      kind: "Working document",
      title: "Research Brief",
      path: "research/brief.md",
      summary: "Define the uncertainty to reduce, name who will act on the answer, and set a time limit and evidence threshold. Agree on when to stop or report that the answer is still uncertain.",
    },
    {
      kind: "Working document",
      title: "Source Register",
      path: "evidence/source-register.md",
      summary: "Record each source’s origin, date, method, audience, and limitations. Check whether apparently separate sources repeat the same underlying evidence.",
    },
    {
      kind: "Working document",
      title: "Decision Brief",
      path: "deliverables/decision-brief.md",
      summary: "Give a recommended action, the evidence on each side, and a credible alternative. Record who decides, by when, and what result would prompt them to revisit the decision.",
    },
  ],
};
