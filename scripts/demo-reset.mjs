#!/usr/bin/env node
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { DEMO_BASE_REPO } from "../src/fork/bases.ts";
import {
  DEMO_BASE_SEED_SHA,
  DEMO_REFERENCE_FORK,
  DEMO_REFERENCE_FORK_SHA,
  DEMO_REHEARSAL_FORK,
} from "../src/demo/fixtures.ts";

const run = promisify(execFile);
const branch = "refs/heads/main";
const shaPattern = /^[0-9a-f]{40}$/;
const purgeUrl = "https://mcp.runstructure.com/demo/purge-subscription";
const usage = "Usage: node --experimental-strip-types scripts/demo-reset.mjs [--apply]\n"
  + "Set GITHUB_TOKEN for preflight. --apply also requires DEMO_TRIGGER_TOKEN.";

async function github(endpoint, token, method = "GET", missingAllowed = false) {
  const response = await fetch(`https://api.github.com${endpoint}`, {
    method,
    redirect: "error",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {
    throw new Error("Could not reach GitHub during rehearsal reset.");
  });
  if (missingAllowed && response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub refused a rehearsal reset request (HTTP ${response.status}).`);
  if (response.status === 204) return undefined;
  return response.json().catch(() => {
    throw new Error("GitHub sent an invalid rehearsal reset response.");
  });
}

async function readRef(repo, ref, token) {
  const data = await github(`/repos/${repo}/git/ref/${ref}`, token);
  if (data?.ref !== `refs/${ref}` || data.object?.type !== "commit" ||
      !shaPattern.test(data.object.sha)) {
    throw new Error(`Could not verify ${repo} ${ref}.`);
  }
  return data.object.sha;
}

async function verifyDescendant(repo, seed, current, token) {
  if (seed === current) return;
  const comparison = await github(`/repos/${repo}/compare/${seed}...${current}`, token);
  if (comparison?.status !== "ahead" || comparison.merge_base_commit?.sha !== seed) {
    throw new Error(`The current state of ${repo} does not descend from the rehearsal seed.`);
  }
}

async function readRehearsalFork(token) {
  const repo = await github(`/repos/${DEMO_REHEARSAL_FORK}`, token, "GET", true);
  if (repo === null) return null;
  if (repo?.full_name !== DEMO_REHEARSAL_FORK || repo.default_branch !== "main" ||
      !Number.isSafeInteger(repo.id)) {
    throw new Error("Could not verify the exact rehearsal repository.");
  }
  const head = await readRef(DEMO_REHEARSAL_FORK, "heads/main", token);
  return { id: repo.id, head };
}

async function verifyRehearsalManifest(head, token) {
  const file = await github(`/repos/${DEMO_REHEARSAL_FORK}/contents/.structure/fork.json?ref=${head}`, token);
  let manifest;
  if (file?.type === "file" && file.encoding === "base64" && typeof file.content === "string") {
    try {
      manifest = JSON.parse(Buffer.from(file.content, "base64").toString("utf8"));
    } catch {
      // Treat invalid content as an unverified manifest.
    }
  }
  if (manifest?.fork_repo !== DEMO_REHEARSAL_FORK || manifest.base_repo !== DEMO_BASE_REPO ||
      manifest.base_tag !== "seed-v1" || typeof manifest.base_commit !== "string" ||
      !shaPattern.test(manifest.base_commit)) {
    throw new Error("The rehearsal repository lacks the expected demo fork manifest.");
  }
  await verifyDescendant(DEMO_BASE_REPO, DEMO_BASE_SEED_SHA, manifest.base_commit, token);
}

async function prepareRestore(temp, repo, seed, token) {
  const cwd = await mkdtemp(join(temp, "repo-"));
  const remote = `https://github.com/${repo}.git`;
  const env = {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    REHEARSAL_GIT_AUTH_HEADER: `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`,
  };
  const git = (args) => run("git", [
    "-c", "http.followRedirects=false",
    "-c", "core.hooksPath=/dev/null",
    "--config-env=http.https://github.com/.extraheader=REHEARSAL_GIT_AUTH_HEADER",
    ...args,
  ], { cwd, env, timeout: 10_000 });

  try {
    await git(["init", "--quiet", "--bare"]);
    await git(["fetch", "--quiet", "--depth=1", "--no-tags", remote, seed]);
  } catch {
    throw new Error(`Could not prepare the pinned restore for ${repo}.`);
  }

  return async (current) => {
    try {
      await git(["push", "--quiet", `--force-with-lease=${branch}:${current}`, remote, `${seed}:${branch}`]);
    } catch {
      throw new Error(`Could not restore ${repo}. Check GitHub access and rerun the preflight for a moved branch.`);
    }
  };
}

async function purgeRehearsalSubscription(token) {
  const response = await fetch(purgeUrl, {
    method: "POST",
    redirect: "error",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ fork_repo: DEMO_REHEARSAL_FORK }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {
    throw new Error("Could not reach the authenticated rehearsal subscription endpoint.");
  });
  if (!response.ok) {
    throw new Error(`Rehearsal subscription purge failed (HTTP ${response.status}).`);
  }
}

export async function resetDemo(apply, githubToken, triggerToken) {
  if (!githubToken) throw new Error("Set GITHUB_TOKEN with access to all rehearsal fixtures.");
  if (apply === true && !triggerToken) throw new Error("Set DEMO_TRIGGER_TOKEN to apply the rehearsal reset.");

  const [seed, baseHead, referenceHead, rehearsal] = await Promise.all([
    readRef(DEMO_BASE_REPO, "tags/seed-v1", githubToken),
    readRef(DEMO_BASE_REPO, "heads/main", githubToken),
    readRef(DEMO_REFERENCE_FORK, "heads/main", githubToken),
    readRehearsalFork(githubToken),
  ]);
  if (seed !== DEMO_BASE_SEED_SHA) throw new Error("The Bright Smile seed-v1 tag has moved.");
  await Promise.all([
    verifyDescendant(DEMO_BASE_REPO, seed, baseHead, githubToken),
    verifyDescendant(DEMO_REFERENCE_FORK, DEMO_REFERENCE_FORK_SHA, referenceHead, githubToken),
    rehearsal && verifyRehearsalManifest(rehearsal.head, githubToken),
  ]);

  console.log(`${DEMO_BASE_REPO} main → seed-v1 (${seed.slice(0, 7)})`);
  console.log(`${DEMO_REFERENCE_FORK} main → ${DEMO_REFERENCE_FORK_SHA.slice(0, 7)} (keep subscription)`);
  console.log(`${DEMO_REHEARSAL_FORK}: ${rehearsal ? "delete verified fork and purge subscription" : "repo absent, purge subscription if present"}`);
  if (apply !== true) {
    console.log("Dry run. Use --apply to perform the reset.");
    return;
  }

  const temp = await mkdtemp(join(tmpdir(), "structure-demo-reset-"));
  try {
    const restoreBase = baseHead !== seed
      ? await prepareRestore(temp, DEMO_BASE_REPO, seed, githubToken)
      : null;
    const restoreReference = referenceHead !== DEMO_REFERENCE_FORK_SHA
      ? await prepareRestore(temp, DEMO_REFERENCE_FORK, DEMO_REFERENCE_FORK_SHA, githubToken)
      : null;

    await purgeRehearsalSubscription(triggerToken);
    await restoreBase?.(baseHead);
    await restoreReference?.(referenceHead);

    const [restoredBase, restoredReference, currentRehearsal] = await Promise.all([
      readRef(DEMO_BASE_REPO, "heads/main", githubToken),
      readRef(DEMO_REFERENCE_FORK, "heads/main", githubToken),
      readRehearsalFork(githubToken),
    ]);
    if (restoredBase !== seed || restoredReference !== DEMO_REFERENCE_FORK_SHA) {
      throw new Error("A fixture branch moved during the reset. Rerun the preflight.");
    }
    if (currentRehearsal) {
      if (!rehearsal || currentRehearsal.id !== rehearsal.id || currentRehearsal.head !== rehearsal.head) {
        throw new Error("The rehearsal fork moved after verification. Rerun the preflight.");
      }
      await github(`/repos/${DEMO_REHEARSAL_FORK}`, githubToken, "DELETE");
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
  console.log("Rehearsal reset complete.");
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  const apply = args.length === 1 && args[0] === "--apply";
  if (args.length > 0 && !apply) throw new Error(usage);
  await resetDemo(apply, process.env.GITHUB_TOKEN?.trim(), process.env.DEMO_TRIGGER_TOKEN?.trim());
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
