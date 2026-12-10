export const DEMO_BASE_REPO = "runstructure/bright-smile-dental";
export const DEMO_BASE_SEED_SHA = "8372a8d63f1dcb362f5e9bba9f730dfb6f21a17c";
export const SEED_TAG = "seed-v1";

export const forkBases = [
  {
    repo: DEMO_BASE_REPO,
    name: "Bright Smile Dental",
    description: "Dental practice operations for client intake, kickoff, and weekly updates.",
    seedSha: DEMO_BASE_SEED_SHA,
    originalNames: ["Bright Smile", "Priya Nair"],
    counts: { playbook_count: 28, identity_count: 5, private_count: 6 },
  },
  {
    repo: "runstructure/sundial",
    name: "Sundial",
    description: "B2B software operations for qualifying, deploying, and supporting an order reconciliation product.",
    seedSha: "2faf5e0ccab748fce694bdd6f95055b9f8e7fd8f",
    originalNames: ["Sundial", "Rowan Vale"],
    counts: { playbook_count: 38, identity_count: 5, private_count: 5 },
  },
  {
    repo: "runstructure/alder-advisory",
    name: "Alder Advisory",
    description: "Boutique consultancy operations for client intake, evidence review, and engagement closeout.",
    seedSha: "76323e06d0d989d89dcef305f011652ecbe066f7",
    originalNames: ["Alder Advisory", "Mira Sloane"],
    counts: { playbook_count: 31, identity_count: 5, private_count: 3 },
  },
  {
    repo: "runstructure/tideglass-hospitality",
    name: "Tideglass Hospitality",
    description: "Small inn operations for guest arrivals, room turnover, and shift handoffs.",
    seedSha: "bceaad1a8fff30d193c06096733d5002ee8470a8",
    originalNames: ["Tideglass", "Lena Marr"],
    counts: { playbook_count: 31, identity_count: 5, private_count: 3 },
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
  return { base_repo: base.repo, base_name: base.name, seed_tag: SEED_TAG, seed_sha: base.seedSha } as const;
}
