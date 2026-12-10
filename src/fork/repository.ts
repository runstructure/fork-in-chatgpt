import fs from "node:fs/promises";
import path from "node:path";
import type { ServerConfig } from "../config.ts";
import { githubApi, normalizeRepo, runGit } from "../github.ts";
import { runStructureCheck, runStructureCompile } from "../structure_cli.ts";
import { DEMO_BASE_REPO } from "./bases.ts";
import { isRegularMode, isUsableText, safeRepoPath } from "./classify.ts";

export const DEMO_ORG = "runstructure";
export const DEMO_BASE_NAME = "Bright Smile Dental";
export const DEMO_SEED_TAG = "seed-v1";
export const LEGACY_DEMO_FORK = "runstructure/oak-ridge-physio";
export const SHA_RE = /^[a-f0-9]{40}$/;

export interface TreeEntry {
  mode: string;
  sha: string;
}

export type Tree = Map<string, TreeEntry>;

export function demoBase(repo: string): typeof DEMO_BASE_REPO {
  if (normalizeRepo(repo).toLowerCase() !== DEMO_BASE_REPO) throw new Error("Unavailable demo base.");
  return DEMO_BASE_REPO;
}

export function demoFork(repo: string): string {
  const slug = repo.toLowerCase();
  if (!/^runstructure\/[a-z0-9][a-z0-9-]{0,99}$/.test(slug) || slug === DEMO_BASE_REPO) {
    throw new Error("Unavailable demo fork.");
  }
  return slug;
}

export function checkedBranch(branch: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(branch) ||
      /\.\.|\/\.|\.lock(?:\/|$)|\/$|\.$|\/\//.test(branch)) {
    throw new Error("Invalid Git branch.");
  }
  return branch;
}

export function checkedSha(sha: string): string {
  if (!SHA_RE.test(sha)) throw new Error("Invalid revision.");
  return sha;
}

export async function api<T>(config: ServerConfig, endpoint: string, init: RequestInit = {}): Promise<T> {
  return githubApi<T>(endpoint, config.githubToken, { ...init, redirect: "error" });
}

export function apiStatus(error: unknown): number | undefined {
  const match = error instanceof Error && /^GitHub API (\d{3}) on /.exec(error.message);
  return match ? Number(match[1]) : undefined;
}

export interface RepoInfo {
  full_name: string;
  default_branch: string;
  description: string | null;
  private: boolean;
}

export async function repoInfo(config: ServerConfig, repo: string): Promise<RepoInfo> {
  const info = await api<RepoInfo>(config, `/repos/${repo}`);
  if (info.full_name.toLowerCase() !== repo) throw new Error("Unexpected repository.");
  checkedBranch(info.default_branch);
  return info;
}

export async function branchHead(config: ServerConfig, repo: string, branch: string): Promise<string | null> {
  try {
    const data = await api<{ object: { type: string; sha: string } }>(
      config, `/repos/${repo}/git/ref/heads/${checkedBranch(branch)}`,
    );
    if (data.object.type !== "commit") throw new Error("Unexpected ref type.");
    return checkedSha(data.object.sha);
  } catch (error) {
    if (apiStatus(error) === 404 || apiStatus(error) === 409) return null;
    throw error;
  }
}

export async function readRemoteTree(config: ServerConfig, repo: string, sha: string): Promise<Tree> {
  const data = await api<{ truncated: boolean; tree: Array<TreeEntry & { path: string; type: string }> }>(
    config, `/repos/${repo}/git/trees/${checkedSha(sha)}?recursive=1`,
  );
  if (data.truncated !== false) throw new Error("Incomplete tree.");
  return new Map(data.tree.filter((entry) => entry.type !== "tree")
    .map(({ path: file, sha: blob, mode }) => [file, { sha: checkedSha(blob), mode }]));
}

export async function readRemoteText(config: ServerConfig, repo: string, entry: TreeEntry): Promise<string | null> {
  if (!isRegularMode(entry.mode)) return null;
  const blob = await api<{ encoding: string; content: string; sha: string }>(
    config, `/repos/${repo}/git/blobs/${checkedSha(entry.sha)}`,
  );
  if (blob.encoding !== "base64" || blob.sha !== entry.sha) throw new Error("Unexpected Git blob.");
  const text = Buffer.from(blob.content, "base64").toString("utf8");
  return isUsableText(text) ? text : null;
}

export function sameEntry(a: TreeEntry | undefined, b: TreeEntry | undefined): boolean {
  return a?.sha === b?.sha && a?.mode === b?.mode;
}

export function git(cwd: string, args: string[], token: string | null = null) {
  return runGit(cwd, [
    "-c", "core.hooksPath=/dev/null",
    "-c", "core.autocrlf=false",
    "-c", "http.followRedirects=false",
    ...args,
  ], token);
}

export async function withWorkspace<T>(config: ServerConfig, fn: (workspace: string) => Promise<T>): Promise<T> {
  await fs.mkdir(config.workDir, { recursive: true });
  const workspace = await fs.mkdtemp(path.join(config.workDir, "structure-fork-"));
  try {
    return await fn(workspace);
  } finally {
    await fs.rm(workspace, { recursive: true, force: true }).catch(() => {});
  }
}

export async function initGit(dir: string): Promise<void> {
  await fs.mkdir(dir);
  await git(dir, ["init", "--quiet", "--template=", "--initial-branch=main"]);
}

export async function fetchSnapshot(config: ServerConfig, dir: string, repo: string, ref: string): Promise<string> {
  await git(dir, ["fetch", "--quiet", "--no-tags", "--depth=1", repoGitUrl(repo), ref], config.githubToken);
  const { stdout } = await git(dir, ["rev-parse", "FETCH_HEAD^{commit}"]);
  return checkedSha(stdout.trim());
}

export async function readGitTree(dir: string, sha: string): Promise<Tree> {
  const { stdout } = await git(dir, ["ls-tree", "-rz", checkedSha(sha)]);
  const entries: Tree = new Map();
  for (const line of stdout.split("\0")) {
    if (!line) continue;
    const tab = line.indexOf("\t");
    const [mode, , blob] = line.slice(0, tab).split(" ");
    entries.set(line.slice(tab + 1), { mode, sha: checkedSha(blob) });
  }
  return entries;
}

export async function readGitText(dir: string, entry: TreeEntry): Promise<string | null> {
  if (!isRegularMode(entry.mode)) return null;
  const { stdout } = await git(dir, ["cat-file", "blob", entry.sha]);
  return isUsableText(stdout) ? stdout : null;
}

export async function writeText(dir: string, file: string, content: string, mode = "100644"): Promise<void> {
  if (!safeRepoPath(file) || !isRegularMode(mode)) throw new Error("Invalid file.");
  const target = path.join(dir, file);
  await fs.mkdir(path.dirname(target), { recursive: true });
  const permissions = mode === "100755" ? 0o755 : 0o644;
  await fs.writeFile(target, content, { mode: permissions });
  await fs.chmod(target, permissions);
}

export async function compileAndCheck(config: ServerConfig, dir: string): Promise<void> {
  if (!(await runStructureCompile(config.structureBin, dir)).ok) throw new Error("Structure compile failed.");
  const check = await runStructureCheck(config.structureBin, dir);
  const report = check.rawJson as { counts?: { error?: number } } | null;
  if (!check.ok || report?.counts?.error !== 0) throw new Error("Structure check failed.");
}

export async function commitAll(dir: string, subject: string): Promise<string> {
  await git(dir, ["add", "--all", "--force"]);
  const { stdout } = await git(dir, ["ls-files", "--stage", "-z"]);
  for (const entry of stdout.split("\0").filter(Boolean)) {
    const tab = entry.indexOf("\t");
    if (!isRegularMode(entry.slice(0, 6)) || !safeRepoPath(entry.slice(tab + 1))) {
      throw new Error("Unsupported entry in the commit.");
    }
  }
  await git(dir, [
    "-c", "user.name=Structure", "-c", "user.email=structure@runstructure.com",
    "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", subject,
  ]);
  const commit = await git(dir, ["rev-parse", "HEAD"]);
  return checkedSha(commit.stdout.trim());
}

export function repoGitUrl(repo: string): string {
  return `https://github.com/${repo}.git`;
}

export async function pushWithLease(
  config: ServerConfig, dir: string, repo: string, branch: string, expected: string | null, commit: string,
): Promise<void> {
  if (!config.githubToken) throw new Error("Missing GitHub write credentials.");
  const ref = `refs/heads/${checkedBranch(branch)}`;
  const sha = checkedSha(commit);
  const { stdout } = await git(dir, ["show", "-s", "--format=%P", sha]);
  if (stdout.trim() !== (expected ?? "")) throw new Error("Unexpected commit parent.");
  await git(dir, [
    "push", "--quiet", `--force-with-lease=${ref}:${expected ?? ""}`, repoGitUrl(demoFork(repo)), `${sha}:${ref}`,
  ], config.githubToken);
}
