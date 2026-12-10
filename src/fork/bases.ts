export const DEMO_ORG = "runstructure";
export const DEMO_BASE_REPO = "runstructure/bright-smile-dental";
export const DEMO_BASE_SEED_SHA = "8372a8d63f1dcb362f5e9bba9f730dfb6f21a17c";
export const SEED_TAG = "seed-v1";
export const workspaceKinds = ["company", "project"] as const;

export const forkBases = [
  {
    repo: DEMO_BASE_REPO,
    name: "Bright Smile Dental",
    kind: "company",
    start: "template",
    description: "Dental practice operations for client intake, kickoff, and weekly updates.",
    seedSha: DEMO_BASE_SEED_SHA,
    originalNames: ["Bright Smile", "Priya Nair"],
    counts: { playbook_count: 28, identity_count: 5, private_count: 6 },
  },
  {
    repo: "runstructure/sundial",
    name: "Sundial",
    kind: "company",
    start: "template",
    description: "B2B software operations for qualifying, deploying, and supporting an order reconciliation product.",
    seedSha: "2faf5e0ccab748fce694bdd6f95055b9f8e7fd8f",
    originalNames: ["Sundial", "Rowan Vale"],
    counts: { playbook_count: 38, identity_count: 5, private_count: 5 },
  },
  {
    repo: "runstructure/alder-advisory",
    name: "Alder Advisory",
    kind: "company",
    start: "template",
    description: "Boutique consultancy operations for client intake, evidence review, and engagement closeout.",
    seedSha: "76323e06d0d989d89dcef305f011652ecbe066f7",
    originalNames: ["Alder Advisory", "Mira Sloane"],
    counts: { playbook_count: 31, identity_count: 5, private_count: 3 },
  },
  {
    repo: "runstructure/tideglass-hospitality",
    name: "Tideglass Hospitality",
    kind: "company",
    start: "template",
    description: "Small inn operations for guest arrivals, room turnover, and shift handoffs.",
    seedSha: "bceaad1a8fff30d193c06096733d5002ee8470a8",
    originalNames: ["Tideglass", "Lena Marr"],
    counts: { playbook_count: 31, identity_count: 5, private_count: 3 },
  },
  {
    repo: "runstructure/ai-device-fleet",
    name: "AI Device Fleet",
    kind: "project",
    start: "template",
    description: "Inventory AI devices, track personal and shared services, and plan maintenance and handoffs.",
    seedSha: "c1a7f8542618ce4a32e77c006b917ec4338fbdb8",
    originalNames: ["AI Device Fleet"],
    readmeLinks: [["Device inventory", "machines/inventory.md"], ["Service registry", "services/service-registry.md"]],
    counts: { playbook_count: 8, identity_count: 2, private_count: 1 },
  },
  {
    repo: "runstructure/consulting-engagement",
    name: "Consulting Engagement",
    kind: "project",
    start: "template",
    description: "Set up one client engagement with scope, evidence, sponsor decisions, deliverables, and a handoff.",
    seedSha: "d9078c78493114e5be5e1ae7c15ad895dccd59c0",
    originalNames: ["Consulting Engagement"],
    readmeLinks: [["Engagement brief", "engagement/brief.md"], ["Evidence register", "evidence/register.md"], ["Client handoff", "deliverables/handoff.md"]],
    counts: { playbook_count: 9, identity_count: 2, private_count: 1 },
  },
  {
    repo: "runstructure/research-sprint",
    name: "Research Sprint",
    kind: "project",
    start: "template",
    description: "Answer a bounded question with a source register, evidence review, and a decision brief.",
    seedSha: "0035d32f8fbf132361b0ad5f8f1cbc0ef19766ee",
    originalNames: ["Research Sprint"],
    readmeLinks: [["Research brief", "research/brief.md"], ["Source register", "evidence/source-register.md"], ["Decision brief", "deliverables/decision-brief.md"]],
    counts: { playbook_count: 7, identity_count: 2, private_count: 1 },
  },
  {
    repo: "runstructure/company-starter",
    name: "Blank company",
    kind: "company",
    start: "blank",
    description: "Begin with your own mission, values, positioning, and voice.",
    seedSha: "be2d8c7b03551656d967eca1d708b8740a054753",
    originalNames: ["Company Starter"],
    counts: { playbook_count: 1, identity_count: 5, private_count: 0 },
  },
  {
    repo: "runstructure/project-starter",
    name: "Blank project",
    kind: "project",
    start: "blank",
    description: "Begin with a project overview, working agreements, and a decision log.",
    seedSha: "9696994dc80a1695cb0f44ab262b3fd5188c407d",
    originalNames: ["Project Starter"],
    readmeLinks: [],
    counts: { playbook_count: 2, identity_count: 2, private_count: 0 },
  },
] as const;

export type ForkBase = (typeof forkBases)[number];
export const forkBaseRepos = forkBases.map(({ repo }) => repo);

export function findForkBase(repo: string): ForkBase | undefined {
  return forkBases.find((base) => base.repo === repo.toLowerCase().replace(/\.git$/, ""));
}

export function isForkBaseRepo(repo: string): boolean {
  return Boolean(findForkBase(repo));
}

export function forkBaseReference(base: ForkBase) {
  return {
    base_repo: base.repo, base_name: base.name, seed_tag: SEED_TAG, seed_sha: base.seedSha,
    kind: base.kind, start: base.start,
  } as const;
}
