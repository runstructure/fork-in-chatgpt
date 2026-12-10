import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { ServerConfig } from "../config.ts";
import { DEMO_BASE_REPO } from "./bases.ts";
import { isRegularMode, prose, safeRepoPath } from "./classify.ts";
import { filterBaseChanges, type ShareableChange } from "./github_compare.ts";
import { resetStructureName } from "./identity.ts";
import {
  manifestClientName, manifestText, MANIFEST_PATH, parseManifest, readForkRevision, type ForkRevision,
} from "./manifest.ts";
import {
  branchHead, commitAll, compileAndCheck, DEMO_BASE_NAME, demoFork, fetchSnapshot, git, initGit, pushWithLease,
  repoInfo, sameEntry, withWorkspace, writeText, type Tree,
} from "./repository.ts";
import { applyUpdateInputSchema, type ApplyUpdateInput, type ApplyUpdateOutput, type GetUpdateOutput } from "./types.ts";

interface Notifications {
  forks_notified_count: number;
  other_forks_notified: string[];
}

interface UpdatePlan {
  fork: ForkRevision;
  files: ShareableChange[];
  update: GetUpdateOutput;
}

function notificationSummary(forkRepo: string, notifications?: Notifications): Notifications {
  const other = new Set<string>();
  for (const repo of notifications?.other_forks_notified ?? []) {
    try {
      const slug = demoFork(repo);
      if (slug !== forkRepo) other.add(slug);
    } catch {
      // Invalid notification recipients are never reflected in tool output.
    }
  }
  const count = notifications?.forks_notified_count ?? 0;
  return {
    forks_notified_count: Number.isSafeInteger(count) && count >= other.size ? count : other.size,
    other_forks_notified: [...other],
  };
}

function proseDiff(change: ShareableChange): string[] {
  const lines = (text: string | undefined) => {
    if (!text) return [];
    const body = change.path.endsWith(".md") ? prose(text) : text;
    return body.replace(/\r\n/g, "\n").trim().split("\n");
  };
  const oldLines = lines(change.before?.text);
  const newLines = lines(change.after?.text);
  let start = 0;
  let endOld = oldLines.length;
  let endNew = newLines.length;
  while (start < endOld && start < endNew && oldLines[start] === newLines[start]) start++;
  while (endOld > start && endNew > start && oldLines[endOld - 1] === newLines[endNew - 1]) {
    endOld--;
    endNew--;
  }
  const display = (sign: string, values: string[]) =>
    values.map((line) => sign + " " + line.replace(/[\p{C}]/gu, "").slice(0, 400));
  return [
    ...display("-", oldLines.slice(start, Math.min(endOld, start + 20))),
    ...display("+", newLines.slice(start, Math.min(endNew, start + 20))),
  ];
}

function blobSha(text: string): string {
  return createHash("sha1").update(`blob ${Buffer.byteLength(text)}\0`).update(text).digest("hex");
}

function preserveClientName(change: ShareableChange, name: string): ShareableChange {
  if (change.path !== "structure.yml") return change;
  const reset = (version: ShareableChange["before"]) => {
    if (!version) return undefined;
    const text = resetStructureName(version.text, name);
    return { text, entry: { ...version.entry, sha: blobSha(text) } };
  };
  return { path: change.path, before: reset(change.before), after: reset(change.after) };
}

function matchesLocal(change: ShareableChange, tree: Tree): boolean {
  const local = tree.get(change.path);
  if (!sameEntry(change.before?.entry, local)) return false;
  if (local) return true;
  if ([...tree.keys()].some((file) => file.startsWith(change.path + "/"))) return false;
  const segments = change.path.split("/");
  return !segments.slice(1).some((_, index) => tree.has(segments.slice(0, index + 1).join("/")));
}

async function readPlan(config: ServerConfig, repo: string, notifications?: Notifications): Promise<UpdatePlan> {
  const [fork, base] = await Promise.all([
    readForkRevision(config, repo),
    repoInfo(config, DEMO_BASE_REPO),
  ]);
  const baseSha = await branchHead(config, DEMO_BASE_REPO, base.default_branch);
  if (!baseSha) throw new Error("Unavailable upstream head.");
  const { summary, changes } = await filterBaseChanges(config, DEMO_BASE_REPO, fork.manifest.base_commit, baseSha);
  const applicable: ShareableChange[] = [];
  const changed = changes.map((raw): GetUpdateOutput["changed_runs_files"][number] => {
    const file = preserveClientName(raw, manifestClientName(fork.manifest));
    const apply = matchesLocal(file, fork.tree);
    if (apply) applicable.push(file);
    return {
      path: file.path,
      change: !file.before ? "added" : !file.after ? "removed" : "modified",
      disposition: apply ? "apply" : "skipped_local_edit",
      diff_lines: proseDiff(file),
      ...(apply ? {} : { explanation: "The fork already changed this file. Your version will stay in place." }),
    };
  });
  return {
    fork,
    files: applicable,
    update: {
      ...summary,
      ...notificationSummary(fork.repo, notifications),
      base_repo: DEMO_BASE_REPO,
      base_name: DEMO_BASE_NAME,
      base_sha: baseSha,
      fork_repo: fork.repo,
      fork_sha: fork.sha,
      up_to_date: changed.length === 0,
      changed_runs_files: changed,
    },
  };
}

export async function getForkProvenance(config: ServerConfig, forkRepo: string) {
  try {
    const { repo, manifest } = await readForkRevision(config, forkRepo);
    return { base_repo: manifest.base_repo, base_commit: manifest.base_commit, fork_repo: repo };
  } catch {
    throw new Error("Could not verify the demo fork.");
  }
}

export async function getUpdate(config: ServerConfig, forkRepo: string, notifications?: Notifications): Promise<GetUpdateOutput> {
  try {
    demoFork(forkRepo);
    return (await readPlan(config, forkRepo, notifications)).update;
  } catch {
    throw new Error("Could not inspect updates for the demo fork.");
  }
}

function currentResult(plan: UpdatePlan, input: ApplyUpdateInput): ApplyUpdateOutput | undefined {
  const { fork, update } = plan;
  const pinned = update.base_sha === input.expected_base_sha && update.fork_sha === input.expected_fork_sha;
  if (update.up_to_date && (pinned || fork.manifest.base_commit === input.expected_base_sha)) {
    return { status: "up_to_date", up_to_date: true, message: "The demo fork is up to date." };
  }
  if (!pinned) {
    return { status: "stale", up_to_date: false, message: "A revision changed. Review the refreshed update.", update };
  }
}

export async function applyUpdate(
  config: ServerConfig, input: ApplyUpdateInput, notifications?: Notifications,
): Promise<ApplyUpdateOutput> {
  try {
    const request = applyUpdateInputSchema.parse(input);
    const repo = demoFork(request.fork_repo);
    if (!config.githubToken) throw new Error("Missing GitHub write credentials.");
    const plan = await readPlan(config, repo, notifications);
    const existing = currentResult(plan, request);
    if (existing) return existing;

    const { fork, files, update } = plan;
    for (const [file, entry] of fork.tree) {
      if (!safeRepoPath(file) || !isRegularMode(entry.mode)) throw new Error("Unsupported fork tree.");
    }

    return await withWorkspace(config, async (workspace) => {
      const dir = path.join(workspace, "destination");
      await initGit(dir);
      if (await fetchSnapshot(config, dir, fork.repo, fork.sha) !== fork.sha) throw new Error("Unexpected fork checkout.");
      await git(dir, ["checkout", "--quiet", "--detach", fork.sha]);

      for (const file of files) {
        if (file.after) await writeText(dir, file.path, file.after.text, file.after.entry.mode);
        else await fs.unlink(path.join(dir, file.path));
      }
      await writeText(dir, MANIFEST_PATH, manifestText({ ...fork.manifest, base_commit: update.base_sha }));
      await compileAndCheck(config, dir);
      const commit = await commitAll(dir, "Apply upstream Structure playbook update");

      const [baseInfo, forkInfo] = await Promise.all([
        repoInfo(config, DEMO_BASE_REPO),
        repoInfo(config, fork.repo),
      ]);
      parseManifest(config, fork.repo, forkInfo, manifestText(fork.manifest));
      const [baseHead, forkHead] = await Promise.all([
        branchHead(config, DEMO_BASE_REPO, baseInfo.default_branch),
        branchHead(config, fork.repo, forkInfo.default_branch),
      ]);
      const refresh = async () => currentResult(await readPlan(config, repo, notifications), request);
      if (baseHead !== update.base_sha || forkHead !== update.fork_sha || forkInfo.default_branch !== fork.branch) {
        const refreshed = await refresh();
        if (refreshed) return refreshed;
        throw new Error("Repository state changed.");
      }

      try {
        await pushWithLease(config, dir, fork.repo, fork.branch, fork.sha, commit);
      } catch (error) {
        const refreshed = await refresh();
        if (refreshed) return refreshed;
        throw error;
      }
      return {
        status: "applied",
        up_to_date: false,
        message: "The approved playbook update was applied.",
        ledger: {
          ...notificationSummary(fork.repo, notifications),
          base_repo: update.base_repo,
          base_name: update.base_name,
          base_sha: update.base_sha,
          base_files_pushed: update.base_files_pushed,
          skipped_private_count: update.skipped_private_count,
          compare_url: update.compare_url,
          commit_url: update.commit_url,
          fork_repo: fork.repo,
          fork_commit_sha: commit,
          applied_files: files.map((file) => file.path),
          skipped_local_edits: update.changed_runs_files.filter((file) => file.disposition === "skipped_local_edit")
            .map((file) => file.path),
          upstream_records_added: 0,
          check_errors: 0,
        },
      };
    });
  } catch {
    return { status: "blocked", up_to_date: false, message: "Could not apply the demo update." };
  }
}
