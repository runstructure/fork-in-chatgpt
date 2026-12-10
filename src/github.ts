import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const GITHUB_API = "https://api.github.com";

export function normalizeRepo(repo: string): string {
  const cleaned = repo.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/+$/, "");
  if (!REPO_RE.test(cleaned)) {
    throw new Error(`Invalid GitHub repository "${repo}". Expected "owner/repo".`);
  }
  return cleaned;
}

export function normalizeRepoRelativePath(relPath: string): string {
  const normalized = path.posix.normalize(relPath.replace(/\\/g, "/")).replace(/^\/+/, "");
  if (!normalized || normalized === "." || normalized.startsWith("..") || normalized.includes("/../")) {
    throw new Error(`Invalid repository path "${relPath}".`);
  }
  return normalized;
}

export function verifyGitHubWebhookSignature(
  secret: string,
  rawBody: Uint8Array,
  signatureHeader: string | undefined,
): boolean {
  if (!secret || !signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false;
  }
  const expected = `sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signatureHeader.trim().toLowerCase(), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function githubApi<T = unknown>(
  endpoint: string,
  token: string | null,
  init: RequestInit = {},
): Promise<T> {
  const url = endpoint.startsWith("http") ? endpoint : `${GITHUB_API}${endpoint}`;
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/vnd.github+json");
  headers.set("X-GitHub-Api-Version", "2022-11-28");
  headers.set("User-Agent", "structure-hosted-mcp/0.1");
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(url, {
    ...init,
    headers,
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    let message = `GitHub API ${res.status} on ${endpoint}`;
    try {
      const parsed = JSON.parse(errText) as { message?: string };
      if (parsed.message) message += `: ${parsed.message}`;
    } catch {
      // keep sanitized status-only message
    }
    throw new Error(message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function gitAuthArgs(token: string | null): string[] {
  if (!token) return [];
  const basic = Buffer.from(`x-access-token:${token}`, "utf8").toString("base64");
  return ["-c", `http.https://github.com/.extraheader=AUTHORIZATION: basic ${basic}`];
}

export async function runGit(
  cwd: string,
  args: string[],
  token: string | null = null,
): Promise<{ stdout: string; stderr: string }> {
  const fullArgs = [...gitAuthArgs(token), ...args];
  return await execFileAsync("git", fullArgs, {
    cwd,
    timeout: 60_000,
    maxBuffer: 10 * 1024 * 1024,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: "0",
    },
  });
}

export async function withClonedRepo<T>(
  workRoot: string,
  repo: string,
  token: string | null,
  fn: (repoDir: string) => Promise<T>,
  options: { depth?: number; ref?: string } = {},
): Promise<T> {
  const slug = normalizeRepo(repo);
  await fs.mkdir(workRoot, { recursive: true });
  const tempDir = await fs.mkdtemp(path.join(workRoot, "repo-"));
  const repoDir = path.join(tempDir, "work");
  try {
    const cloneArgs = ["clone", "--quiet"];
    if (options.depth) {
      cloneArgs.push("--depth", String(options.depth));
    }
    if (options.ref) {
      cloneArgs.push("--branch", options.ref);
    }
    cloneArgs.push(`https://github.com/${slug}.git`, repoDir);
    await runGit(tempDir, cloneArgs, token);
    return await fn(repoDir);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

export interface PullRequestSummary {
  number: number;
  title: string;
  state: string;
  draft: boolean;
  branch: string;
  author: string;
  url: string;
  updatedAt: string;
}

export async function listOpenPullRequests(
  repo: string,
  token: string | null,
): Promise<PullRequestSummary[]> {
  const slug = normalizeRepo(repo);
  const prs = await githubApi<
    Array<{
      number: number;
      title: string;
      state: string;
      draft?: boolean;
      head?: { ref?: string };
      user?: { login?: string };
      html_url: string;
      updated_at: string;
    }>
  >(`/repos/${slug}/pulls?state=open&per_page=30`, token);

  return prs.map((pr) => ({
    number: pr.number,
    title: pr.title,
    state: pr.state,
    draft: Boolean(pr.draft),
    branch: pr.head?.ref ?? "",
    author: pr.user?.login ?? "unknown",
    url: pr.html_url,
    updatedAt: pr.updated_at,
  }));
}

export async function getRepoDefaultBranch(
  repo: string,
  token: string | null,
): Promise<{ defaultBranch: string; fullName: string; private: boolean; url: string }> {
  const slug = normalizeRepo(repo);
  const data = await githubApi<{
    default_branch: string;
    full_name: string;
    private: boolean;
    html_url: string;
  }>(`/repos/${slug}`, token);
  return {
    defaultBranch: data.default_branch,
    fullName: data.full_name,
    private: data.private,
    url: data.html_url,
  };
}

export async function createGitHubRepo(opts: {
  name: string;
  org?: string;
  description?: string;
  isPrivate?: boolean;
  token: string;
}): Promise<{ fullName: string; htmlUrl: string; cloneUrl: string; defaultBranch: string }> {
  const endpoint = opts.org ? `/orgs/${encodeURIComponent(opts.org)}/repos` : "/user/repos";
  const created = await githubApi<{
    full_name: string;
    html_url: string;
    clone_url: string;
    default_branch: string;
  }>(endpoint, opts.token, {
    method: "POST",
    body: JSON.stringify({
      name: opts.name,
      description: opts.description ?? "",
      private: opts.isPrivate ?? true,
      auto_init: false,
    }),
  });
  return {
    fullName: created.full_name,
    htmlUrl: created.html_url,
    cloneUrl: created.clone_url,
    defaultBranch: created.default_branch || "main",
  };
}

export async function createPullRequest(opts: {
  repo: string;
  title: string;
  body: string;
  head: string;
  base: string;
  token: string;
}): Promise<{ number: number; url: string }> {
  const slug = normalizeRepo(opts.repo);
  const created = await githubApi<{ number: number; html_url: string }>(`/repos/${slug}/pulls`, opts.token, {
    method: "POST",
    body: JSON.stringify({
      title: opts.title,
      body: opts.body,
      head: opts.head,
      base: opts.base,
    }),
  });
  return { number: created.number, url: created.html_url };
}
