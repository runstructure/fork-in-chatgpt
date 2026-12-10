import path from "node:path";
import type { ServerConfig } from "../config.ts";
import { DEMO_BASE_REPO, DEMO_ORG, SEED_TAG, isForkBaseRepo } from "./bases.ts";
import {
  classifyFile, isAlwaysPrivate, isGeneratedPath, isHookPath, isRegularMode, referencesPrivatePath,
} from "./classify.ts";
import { originalNamePattern, newIdentity, newProjectIdentity, resetStructureName } from "./identity.ts";
import { creationDescription, creationId, manifestText, MANIFEST_PATH, readForkRevision } from "./manifest.ts";
import { readInstalledPackReceipt } from "./pack.ts";
import {
  api, apiStatus, branchHead, checkedBranch, checkedSha, commitAll, compileAndCheck, fetchSnapshot, initGit,
  LEGACY_DEMO_FORK, pushWithLease, readGitText, readGitTree, readRemoteText, repoInfo, trustedBase, withWorkspace,
  workspaceFiles, writeText, type RepoInfo,
} from "./repository.ts";
import { forkAnswersSchema, type ForkAnswers, type ForkReceipt } from "./types.ts";

const MAX_NAME_ATTEMPTS = 20;

export interface ForkCreation {
  receipt: ForkReceipt;
  reused: boolean;
}

function clientSlug(name: string): string {
  const slug = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 90).replace(/-+$/, "");
  if (slug === "maple-vet-clinic") return "maple-vet";
  return slug || "company-fork";
}

async function locateRepo(config: ServerConfig, repo: string): Promise<RepoInfo | null> {
  try {
    return await repoInfo(config, repo);
  } catch (error) {
    if (apiStatus(error) === 404) return null;
    throw error;
  }
}

export async function createFork(config: ServerConfig, baseRepo: string, input: ForkAnswers, selectedSeed?: string): Promise<ForkCreation> {
  try {
    const base = trustedBase(baseRepo);
    const seed = checkedSha(selectedSeed ?? base.seedSha);
    const { client_name, owner_and_voice, about } = forkAnswersSchema.parse(input);
    if (!config.githubToken || /[\p{C}]/u.test(client_name) || /\0/.test(owner_and_voice + about)) {
      throw new Error("Invalid fork request.");
    }
    const legacyBase = base.repo === DEMO_BASE_REPO;
    if (!legacyBase && seed !== base.seedSha) throw new Error("Unexpected seed.");
    const revision = legacyBase ? [base.repo] : [base.repo, seed];
    const id = creationId(config, [...revision, client_name, owner_and_voice, about]);
    return await withWorkspace(config, async (workspace) => {
      const source = path.join(workspace, "source");
      const destination = path.join(workspace, "destination");
      await Promise.all([initGit(source), initGit(destination)]);
      if (await fetchSnapshot(config, source, base.repo, seed) !== seed) throw new Error("Unexpected seed.");

      const tree = await readGitTree(source, seed);
      const bands = { runs: 0, identity: 0, excluded_private: 0 };
      const forkedAt = new Date().toISOString();
      const answers = { client_name, owner_and_voice, about };
      const date = forkedAt.slice(0, 10);
      const identity: Record<string, string> = base.kind === "project"
        ? newProjectIdentity(answers, base.readmeLinks)
        : newIdentity(answers, date, legacyBase ? "Practice Owner" : "Company Owner");
      const resetPaths = new Set<string>();
      const privatePaths = new Set<string>();
      const playbook: { file: string; content: string; mode: string }[] = [];
      const still_mentions_original: string[] = [];
      const originalName = originalNamePattern(base);
      for (const [file, entry] of tree) {
        if (!isRegularMode(entry.mode) || isAlwaysPrivate(file)) {
          privatePaths.add(file);
          continue;
        }
        if (isGeneratedPath(file)) continue;
        const text = await readGitText(source, entry);
        const band = text === null ? "private" : classifyFile(file, text, entry.mode);
        if (band === "private" || text === null) {
          privatePaths.add(file);
          continue;
        }
        if (band === "identity") {
          if (!Object.hasOwn(identity, file)) throw new Error("Unexpected identity layout.");
          resetPaths.add(file);
          bands.identity++;
          await writeText(destination, file, identity[file]);
        } else if (band === "runs") {
          const content = file === "structure.yml" ? resetStructureName(text, client_name) : text;
          playbook.push({ file, content, mode: entry.mode });
        }
      }
      if (resetPaths.size !== Object.keys(identity).length) throw new Error("Incomplete template identity.");
      if (base.kind === "project") {
        await writeText(destination, "decisions.md", `---\ntype: record\nstanding: active\nowner: owner\nupdated: ${date}\n---\n\n# Decisions\n\nRecord each decision, its rationale, and its date.\n`);
        await writeText(destination, "memory/README.md", "# Memory\n\nKeep working notes and checkpoints here.\n");
      }
      bands.excluded_private = privatePaths.size;
      for (const { file, content, mode } of playbook) {
        if (referencesPrivatePath(file, content, privatePaths)) {
          bands.excluded_private++;
          continue;
        }
        if (!isHookPath(file)) bands.runs++;
        if (originalName.test(content) || originalName.test(file)) still_mentions_original.push(file);
        await writeText(destination, file, content, mode);
      }

      const rootName = clientSlug(client_name);
      for (let attempt = 1; attempt <= MAX_NAME_ATTEMPTS; attempt++) {
        const name = attempt === 1 ? rootName : `${rootName}-${attempt}`;
        const repo = `${DEMO_ORG}/${name}`;
        if (isForkBaseRepo(repo) || repo === LEGACY_DEMO_FORK) continue;
        const description = creationDescription(config, repo, id, base);
        let info = await locateRepo(config, repo);
        if (info && (!info.private || info.description !== description)) continue;

        const receipt = (sha: string, branch: string, files: ForkReceipt["workspace_files"]): ForkReceipt => ({
          base_repo: base.repo, base_name: base.name, base_sha: seed, seed_sha: seed, fork_repo: repo,
          fork_url: `https://github.com/${repo}`, fork_commit_sha: sha, client_name,
          fork_branch: branch, workspace_files: files,
          playbook_count: bands.runs, identity_count: bands.identity,
          skipped_private_count: bands.excluded_private, still_mentions_original, check_errors: 0, pack_ids: [],
        });
        const existingHead = async (branch: string): Promise<ForkReceipt | undefined> => {
          if (!await branchHead(config, repo, branch)) return undefined;
          const found = await readForkRevision(config, repo);
          if (!("creation_id" in found.manifest) || found.manifest.creation_id !== id) {
            throw new Error("Unexpected fork provenance.");
          }
          return (await readInstalledPackReceipt(config, found)) ?? receipt(found.sha, found.branch,
            await workspaceFiles(base, found.tree, (entry) => readRemoteText(config, repo, entry)));
        };
        if (info) {
          const existing = await existingHead(info.default_branch);
          if (existing) return { receipt: existing, reused: true };
        }

        await writeText(destination, MANIFEST_PATH, manifestText({
          base_repo: base.repo, base_commit: seed, base_tag: SEED_TAG, seed_commit: seed, forked_at: forkedAt,
          bands, fork_repo: repo, client_name, creation_id: id, pack_ids: [],
        }));
        await compileAndCheck(config, destination);

        if (!info) {
          try {
            info = await api<RepoInfo>(config, `/orgs/${DEMO_ORG}/repos`, {
              method: "POST",
              body: JSON.stringify({ name, private: true, description, auto_init: false }),
            });
          } catch (error) {
            if (apiStatus(error) !== 422 && apiStatus(error) !== 409) throw error;
            info = await locateRepo(config, repo);
            if (!info) throw error;
            if (!info.private || info.description !== description) continue;
          }
        }
        if (!info.private || info.full_name.toLowerCase() !== repo || info.description !== description) {
          throw new Error("Unexpected destination repository.");
        }
        const branch = checkedBranch(info.default_branch || "main");
        const head = await existingHead(branch);
        if (head) return { receipt: head, reused: true };
        const commit = await commitAll(destination, "Create Structure demo fork");
        const publishedTree = await readGitTree(destination, commit);
        const published = receipt(commit, branch, await workspaceFiles(base, publishedTree, (entry) => readGitText(destination, entry)));
        try {
          await pushWithLease(config, destination, repo, branch, null, commit);
        } catch (error) {
          const published = await existingHead(branch);
          if (published) return { receipt: published, reused: true };
          throw error;
        }
        return { receipt: published, reused: false };
      }
      throw new Error("No available demo fork name.");
    });
  } catch {
    throw new Error("Could not create the demo fork.");
  }
}
