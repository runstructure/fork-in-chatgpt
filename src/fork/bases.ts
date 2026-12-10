export const DEMO_BASE_REPO = "runstructure/bright-smile-dental";

export function isForkBaseRepo(repo: string): boolean {
  return repo.toLowerCase().replace(/\.git$/, "") === DEMO_BASE_REPO;
}
