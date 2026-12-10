import { createHash } from "node:crypto";
import path from "node:path";
import type { ServerConfig } from "../config.ts";
import { runStructureCheck } from "../structure_cli.ts";
import type { ForkBase } from "./bases.ts";
import {
  classifyFile, isAlwaysPrivate, isGeneratedPath, isHookPath, isRegularMode, referencesPrivatePath, safeRepoPath,
} from "./classify.ts";
import { originalNamePattern } from "./identity.ts";
import {
  MANIFEST_PATH, manifestClientName, manifestText, parseManifest, readForkRevision, type ForkRevision,
} from "./manifest.ts";
import { optionalPackDocuments } from "./optional_pack_documents.ts";
import { packs, type PackId } from "./pack_catalog.ts";
import {
  commitAll, compileAndCheck, fetchSnapshot, git, initGit, pushWithLease,
  readGitText, readGitTree, repoInfo, sameEntry, trustedBase, withWorkspace, workspaceFiles, writeText, type Tree,
} from "./repository.ts";
import {
  forkReceiptSchema, installPackInputSchema, installPackOutputSchema, type ForkReceipt, type InstallPackInput, type InstallPackOutput,
} from "./types.ts";

const PACK_DEPARTMENT_AGENTS = /^departments\/(?:marketing|partnerships|people)\/AGENTS\.md$/;

// Adapted from Structure's marketing templates for an approval-led outbound playbook.
function packFiles(packId: PackId, date: string) {
  const doc = (type: "mission" | "canon" | "process", title: string, body: string) =>
    `---\ntype: ${type}\nstanding: draft\nowner: owner\nupdated: ${date}\n---\n\n# ${title}\n\n${body}\n`;
  if (packId !== "gtm-outbound") {
    return new Map(optionalPackDocuments[packId].map(({ path, type, title, body }) => [path, doc(type, title, body)]));
  }
  return new Map([
    ["departments/marketing/mission.md", doc("mission", "Marketing Mission",
      "Build a small, measurable pipeline of qualified conversations. Start with one audience and one outreach channel. The owner reviews each proposed campaign before it goes out.")],
    ["departments/marketing/content-strategy.md", doc("canon", "Outbound Content Strategy",
      "Define one reader, the problem they already recognize, and the evidence that makes our offer relevant. Draft one short message in the company voice and make the next step easy to decline. Use approved claims and permissioned contact lists. Track qualified replies and pause when recipients ask to stop.")],
    ["departments/marketing/listening-brief.md", doc("canon", "Market Listening Brief",
      "Look for changes that make the audience's problem more urgent. Review public announcements and approved summary feedback before commentary. Keep an observation only when it names a source, describes a specific change, and could alter the audience, message, or offer. Bring the strongest observations to the owner each week.")],
    ["departments/marketing/processes/outbound-review.md", doc("process", "Outbound Campaign Review",
      "1. Draft a brief with the audience, problem, channel, and measure of success.\n2. Verify the claims, permissions, and opt-out handling.\n3. Ask the owner to approve the brief and message before sending.\n4. Review aggregate replies and opt-outs before deciding whether to repeat the campaign.")],
  ]);
}

class PackConflict extends Error {}

function isGenerated(file: string): boolean {
  return isGeneratedPath(file) || PACK_DEPARTMENT_AGENTS.test(file);
}

async function checkoutFork(config: ServerConfig, dir: string, fork: ForkRevision): Promise<Tree> {
  await initGit(dir);
  if (await fetchSnapshot(config, dir, fork.repo, fork.sha) !== fork.sha) throw new Error("Unexpected fork checkout.");
  const tree = await readGitTree(dir, fork.sha);
  if (!sameEntry(tree.get(MANIFEST_PATH), fork.tree.get(MANIFEST_PATH))) throw new Error("Unexpected fork manifest.");
  for (const [file, entry] of tree) {
    if (!safeRepoPath(file) || !isRegularMode(entry.mode)) throw new Error("Unsupported fork tree.");
  }
  await git(dir, ["checkout", "--quiet", "--detach", fork.sha]);
  return tree;
}

async function scanMentions(dir: string, tree: Tree, base: ForkBase): Promise<string[]> {
  const privatePaths = new Set<string>();
  const mentions = new Map<string, string>();
  const originalName = originalNamePattern(base);
  for (const [file, entry] of tree) {
    if (file === MANIFEST_PATH || isGenerated(file)) continue;
    const text = isAlwaysPrivate(file) ? null : await readGitText(dir, entry);
    const band = text === null ? "private" : classifyFile(file, text, entry.mode);
    if (band === "private") privatePaths.add(file);
    if (band === "runs" && text !== null && (originalName.test(file) || originalName.test(text))) {
      mentions.set(file, text);
    }
  }
  return [...mentions].filter(([file, text]) => !referencesPrivatePath(file, text, privatePaths))
    .map(([file]) => file).sort();
}

async function receipt(dir: string, fork: ForkRevision, checkErrors: number): Promise<ForkReceipt> {
  const { manifest } = fork;
  const base = trustedBase(manifest.base_repo);
  return forkReceiptSchema.parse({
    base_repo: base.repo, base_name: base.name, base_sha: manifest.base_commit,
    seed_sha: ("seed_commit" in manifest ? manifest.seed_commit : undefined) ?? base.seedSha,
    fork_repo: fork.repo, fork_url: `https://github.com/${fork.repo}`, fork_commit_sha: fork.sha,
    fork_branch: fork.branch, workspace_files: await workspaceFiles(base, fork.tree, (entry) => readGitText(dir, entry)),
    client_name: manifestClientName(manifest), playbook_count: manifest.bands.runs,
    identity_count: manifest.bands.identity, skipped_private_count: manifest.bands.excluded_private,
    still_mentions_original: await scanMentions(dir, fork.tree, base), check_errors: checkErrors,
    pack_ids: manifest.pack_ids ?? [],
  });
}

export async function readInstalledPackReceipt(config: ServerConfig, fork: ForkRevision, packId?: PackId): Promise<ForkReceipt | undefined> {
  const installed = fork.manifest.pack_ids;
  if (!installed?.length || (packId && !installed.includes(packId))) return;
  return await withWorkspace(config, async (workspace) => {
    const dir = path.join(workspace, "destination");
    const tree = await checkoutFork(config, dir, fork);
    const check = await runStructureCheck(config.structureBin, dir);
    const report = check.rawJson as { counts?: { error?: number } } | null;
    const errors = report?.counts?.error;
    if (errors === undefined || !Number.isSafeInteger(errors) || errors < 0 || check.exitCode !== (errors ? 1 : 0)) {
      throw new Error("Structure check failed.");
    }
    return await receipt(dir, { ...fork, tree }, errors);
  });
}

function compilerOwned(text: string | null): boolean {
  if (text === null) return false;
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  const marker = lines.findIndex((line) => /^(?:<!--|#) Generated by `structure compile` /.test(line));
  if (marker < 0) return false;
  const checksum = / Checksum ([a-f0-9]{16}) \(this file without this line\)\./.exec(lines[marker]);
  if (!checksum) return true;
  lines.splice(marker, 1);
  return createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 16) === checksum[1];
}

async function verifyCommit(dir: string, before: Tree, after: Tree, writes: Map<string, string>): Promise<void> {
  for (const [file, expected] of writes) {
    const entry = after.get(file);
    if (entry?.mode !== "100644" || await readGitText(dir, entry) !== expected) throw new Error("Unexpected pack content.");
  }
  for (const file of new Set([...before.keys(), ...after.keys()])) {
    const previous = before.get(file);
    const next = after.get(file);
    if (writes.has(file) || sameEntry(previous, next)) continue;
    if ((!isGenerated(file) && !isHookPath(file)) || !next || !(await compilerOwned(await readGitText(dir, next))) ||
        (previous && (previous.mode !== next.mode || !compilerOwned(await readGitText(dir, previous))))) {
      throw new Error("Unexpected compile changes.");
    }
  }
}

function alreadyInstalled(current: ForkReceipt, name: string): InstallPackOutput {
  return { status: "already_installed", receipt: current, installed_files: [], message: `${name} is already installed.` };
}

export async function installPack(config: ServerConfig, input: InstallPackInput): Promise<InstallPackOutput> {
  const pack = packs.find(({ id }) => id === input.pack_id);
  const name = pack?.name ?? "the pack";
  try {
    const { fork_repo, pack_id } = installPackInputSchema.parse(input);
    if (!config.githubToken) throw new Error("Missing GitHub write credentials.");
    const fork = await readForkRevision(config, fork_repo);
    if (trustedBase(fork.manifest.base_repo).kind === "project") throw new Error("This pack is for company templates.");
    const installed = await readInstalledPackReceipt(config, fork, pack_id);
    if (installed) return alreadyInstalled(installed, name);

    return await withWorkspace(config, async (workspace) => {
      const dir = path.join(workspace, "destination");
      const before = await checkoutFork(config, dir, fork);
      const files = packFiles(pack_id, new Date().toISOString().slice(0, 10));
      const targets = [...files.keys()];
      for (const file of before.keys()) {
        const existing = file.toLowerCase();
        if (targets.some((target) =>
          existing === target || existing.startsWith(`${target}/`) || target.startsWith(`${existing}/`))) {
          throw new PackConflict();
        }
      }

      const manifest = {
        ...fork.manifest,
        bands: { ...fork.manifest.bands, runs: fork.manifest.bands.runs + files.size },
        pack_ids: [...fork.manifest.pack_ids ?? [], pack_id],
      };
      const writes = new Map([...files, [MANIFEST_PATH, manifestText(manifest)]]);
      for (const [file, text] of writes) await writeText(dir, file, text);
      await compileAndCheck(config, dir);
      const sha = await commitAll(dir, `Install ${name}`);
      const tree = await readGitTree(dir, sha);
      await verifyCommit(dir, before, tree, writes);
      const result = installPackOutputSchema.parse({
        status: "installed", receipt: await receipt(dir, { ...fork, sha, tree, manifest }, 0),
        installed_files: targets, message: `Installed ${name}.`,
      });

      const info = await repoInfo(config, fork.repo);
      if (info.default_branch !== fork.branch) throw new Error("The destination branch changed.");
      parseManifest(config, fork.repo, info, manifestText(fork.manifest));
      try {
        await pushWithLease(config, dir, fork.repo, fork.branch, fork.sha, sha);
      } catch (error) {
        const current = await readInstalledPackReceipt(config, await readForkRevision(config, fork.repo), pack_id);
        if (current) return alreadyInstalled(current, name);
        throw error;
      }
      return result;
    });
  } catch (error) {
    if (error instanceof PackConflict) throw new Error(`${name} conflicts with existing operating files.`);
    throw new Error(`Could not install ${name}.`);
  }
}
