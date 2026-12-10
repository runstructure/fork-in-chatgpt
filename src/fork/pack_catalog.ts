export const packIds = ["gtm-outbound", "referral-partners", "team-onboarding"] as const;
export type PackId = typeof packIds[number];

export const packs: readonly {
  id: PackId;
  name: string;
  description: string;
  fileCount: number;
  search: string;
}[] = [
  {
    id: "gtm-outbound",
    name: "Go-to-market",
    description: "Plan outbound campaigns, develop messages, and review outreach before sending.",
    fileCount: 4,
    search: "gtm pack go to market go-to-market marketing outbound",
  },
  {
    id: "referral-partners",
    name: "Referral Partners",
    description: "Set up referral agreements, consent-based handoffs, and a partner review routine.",
    fileCount: 3,
    search: "local referral partnership handoff network",
  },
  {
    id: "team-onboarding",
    name: "Team Onboarding",
    description: "Give new hires a first-week plan, a buddy, and a check-in with their manager.",
    fileCount: 3,
    search: "people hiring employees new hire training staff",
  },
];
