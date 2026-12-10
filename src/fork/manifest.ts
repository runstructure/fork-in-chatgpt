import { createHmac } from "node:crypto";
import { z } from "zod";
import type { ServerConfig } from "../config.ts";
import { DEMO_BASE_REPO, forkBases, SEED_TAG, type ForkBase } from "./bases.ts";
import { forkBaseRepoSchema, packIdSchema } from "./types.ts";
import {
  branchHead, demoFork, LEGACY_DEMO_FORK, readRemoteText, readRemoteTree, repoInfo, SHA_RE, trustedBase,
  type RepoInfo, type Tree,
} from "./repository.ts";

export const MANIFEST_PATH = ".structure/fork.json";
const count = z.number().int().nonnegative();

const manifestFields = {
  base_commit: z.string().regex(SHA_RE),
  base_tag: z.literal(SEED_TAG),
  forked_at: z.iso.datetime(),
  bands: z.strictObject({ runs: count, identity: count, excluded_private: count }),
  pack_ids: z.array(packIdSchema).optional(),
};
const legacyManifestSchema = z.strictObject({ ...manifestFields, base_repo: z.literal(DEMO_BASE_REPO) });
const createdManifestSchema = z.strictObject({
  ...manifestFields,
  base_repo: forkBaseRepoSchema,
  seed_commit: z.string().regex(SHA_RE).optional(),
  fork_repo: z.string(),
  client_name: z.string().min(1).max(100),
  creation_id: z.string().regex(/^[a-f0-9]{64}$/),
});
type CreatedManifest = z.infer<typeof createdManifestSchema>;
export type ForkManifest = z.infer<typeof legacyManifestSchema> | CreatedManifest;

export function creationId(config: ServerConfig, answers: readonly string[]): string {
  return sign(config, JSON.stringify(answers));
}

function sign(config: ServerConfig, input: string): string {
  const key = config.githubWebhookSecret ?? config.githubToken;
  if (!key) throw new Error("Missing fork provenance credentials.");
  return createHmac("sha256", key).update(input).digest("hex");
}

export function creationDescription(config: ServerConfig, repo: string, id: string, base?: ForkBase): string {
  // Keep the legacy signature valid for Maple Vet and the rehearsal reset.
  const source = base && base.repo !== DEMO_BASE_REPO ? `:${base.repo}:${base.seedSha}` : "";
  return `Structure demo fork ${id}.${sign(config, `${repo}:${id}${source}`)}`;
}

export function parseManifest(config: ServerConfig, repo: string, info: RepoInfo, text: string): ForkManifest {
  const json: unknown = JSON.parse(text);
  if (repo === LEGACY_DEMO_FORK) return legacyManifestSchema.parse(json);
  const manifest = createdManifestSchema.parse(json);
  const base = trustedBase(manifest.base_repo);
  if (manifest.fork_repo !== repo || !info.private ||
      (base.repo !== DEMO_BASE_REPO && manifest.seed_commit !== base.seedSha) ||
      info.description !== creationDescription(config, repo, manifest.creation_id, base)) {
    throw new Error("Unrecognized fork provenance.");
  }
  return manifest;
}

export function manifestClientName(manifest: ForkManifest): string {
  return "client_name" in manifest ? manifest.client_name : "Oak Ridge Physio";
}

export interface ForkRevision {
  repo: string;
  branch: string;
  sha: string;
  tree: Tree;
  manifest: ForkManifest;
}

export async function readForkRevision(config: ServerConfig, input: string): Promise<ForkRevision> {
  const repo = demoFork(input);
  const info = await repoInfo(config, repo);
  if (repo !== LEGACY_DEMO_FORK) {
    const marker = /^Structure demo fork ([a-f0-9]{64})\.[a-f0-9]{64}$/.exec(info.description ?? "");
    if (!info.private || !marker || !forkBases.some((base) => info.description === creationDescription(config, repo, marker[1], base))) {
      throw new Error("Unrecognized demo fork.");
    }
  }
  const branch = info.default_branch;
  const sha = await branchHead(config, repo, branch);
  if (!sha) throw new Error("Unavailable fork head.");
  const tree = await readRemoteTree(config, repo, sha);
  const entry = tree.get(MANIFEST_PATH);
  if (!entry || entry.mode !== "100644") throw new Error("Missing fork provenance.");
  const text = await readRemoteText(config, repo, entry);
  if (!text) throw new Error("Missing fork provenance.");
  const manifest = parseManifest(config, repo, info, text);
  return { repo, branch, sha, tree, manifest };
}

export function manifestText(manifest: ForkManifest): string {
  return JSON.stringify(manifest, null, 2) + "\n";
}
