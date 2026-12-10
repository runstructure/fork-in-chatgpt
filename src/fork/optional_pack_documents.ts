export const optionalPackDocuments = {
  "referral-partners": [
    {
      path: "departments/partnerships/mission.md",
      type: "mission",
      title: "Referral Partnerships Mission",
      body: `Build a small network of partners who can introduce customers to a service that fits their needs. Start with one service, one customer segment, and up to three complementary partners.

The partnerships lead owns follow-up. The company owner approves new arrangements, incentives, and outreach. Review qualified introductions and timely follow-up each month to decide which relationships to continue.`,
    },
    {
      path: "departments/partnerships/referral-guide.md",
      type: "canon",
      title: "Referral Partner Guide",
      body: `## Choose a partner

- Identify the customers you both serve and the problem each business can help solve.
- Agree on a clear fit, a named point of contact, and an expected response time.
- Document any incentive, disclosure, and terms for the company owner to review before outreach.

## Make an introduction

Ask both parties whether they want the introduction and what information they are comfortable sharing. After they agree, send a short note with the reason for the match, the agreed details, and one next step. Use the approved customer system to record consent and contact details. Share only aggregate results in the playbook.`,
    },
    {
      path: "departments/partnerships/processes/referral-review.md",
      type: "process",
      title: "Referral Review",
      body: `1. When a new referral arrives, check it against the agreed customer fit and confirm both parties agreed to the introduction.
2. Assign a follow-up owner and a due date in the approved customer system. Route new partner terms, incentives, or exceptions to the company owner for approval.
3. Once approved, acknowledge the referral and explain the next step to each party. Close the loop with the partner at the agreed interval using the information the customer agreed to share.
4. Each month, count introductions received, qualified, and followed up on time. Agree on one improvement and assign it an owner and a due date.`,
    },
  ],
  "team-onboarding": [
    {
      path: "departments/people/mission.md",
      type: "mission",
      title: "Team Onboarding Mission",
      body: `Help every new teammate understand what they own, find the people who can help, and complete a small piece of useful work in their first week.

The hiring manager owns the onboarding plan and approves access requests. A named buddy handles day-to-day questions. Review the first-week check-in to remove blockers and improve the next onboarding plan.`,
    },
    {
      path: "departments/people/onboarding-guide.md",
      type: "canon",
      title: "Team Onboarding Guide",
      body: `## Before day one

Confirm the start date, manager, and buddy. Ask the manager to approve role-appropriate access. Schedule a short welcome, a role walkthrough, and a first-week check-in. Prepare one starter task with an example of a completed result.

## During the first week

- On day one, review role expectations, show where the team works, and verify that the teammate has the access needed for the starter task.
- By midweek, have the buddy observe the starter task and make time for questions.
- By the end of the week, review the completed task and agree on one priority for the following week.

Use the approved personnel system for individual onboarding records. Keep this guide focused on the repeatable steps and shared team resources.`,
    },
    {
      path: "departments/people/processes/first-week-check-in.md",
      type: "process",
      title: "First-Week Check-In",
      body: `1. The manager schedules a 20-minute conversation by the end of the first week and reviews the starter task with the buddy beforehand.
2. Ask what the teammate completed, where they needed help, and which part of the role or workflow still feels unclear.
3. Agree on one next-week goal. Assign an owner and due date to each blocker. Get manager approval for any change in access or responsibilities.
4. Record the agreed follow-up in the approved personnel system and check progress at the next one-on-one. Update the reusable onboarding guide with any general improvement.`,
    },
  ],
} as const;
