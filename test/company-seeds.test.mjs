import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import { prepareCompanySeeds } from "../scripts/prepare-company-seeds.mjs";
import { loadConfig } from "../src/config.ts";
import { findForkBase, forkBases, SEED_TAG } from "../src/fork/bases.ts";
import { createFork } from "../src/fork/fork.ts";
import { IDENTITY_FILES } from "../src/fork/identity.ts";
import { MANIFEST_PATH, parseManifest } from "../src/fork/manifest.ts";
import { installPack } from "../src/fork/pack.ts";
import { forkDefaultsForBase } from "../src/fork/types.ts";
import { applyUpdate, getUpdate } from "../src/fork/update.ts";

const structureBin = process.env.STRUCTURE_BIN || "structure";
const structureEnv = { ...process.env, STRUCTURE_NO_UPDATE_CHECK: "1", STRUCTURE_NO_COUNT: "1" };

function git(cwd, ...args) {
  return execFileSync("git", [
    "-c", "user.name=Fixtures", "-c", "user.email=fixtures@example.invalid",
    "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", ...args,
  ], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function structure(cwd, ...args) {
  return execFileSync(structureBin, args, { cwd, encoding: "utf8", env: structureEnv });
}

function assertChecked(dir) {
  const report = JSON.parse(structure(dir, "check", "--json"));
  assert.deepEqual(report.counts, { error: 0, warn: 0, info: 0 });
}

test("catalog seed pins produce checked fresh-root forks through local Git remotes", async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "structure-company-proof-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const seeds = prepareCompanySeeds(path.join(root, "seeds"));
  assert.deepEqual(seeds.map(({ slug }) => `runstructure/${slug}`).sort(), forkBases.slice(1).map(({ repo }) => repo).sort());

  const remotes = path.join(root, "remotes");
  mkdirSync(path.join(remotes, "runstructure"), { recursive: true });
  const config = {
    ...loadConfig({}),
    githubToken: "fixture-token",
    githubWebhookSecret: "fixture-secret",
    workDir: path.join(root, "work"),
    structureBin,
  };
  const gitEnv = {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `url.file://${remotes}/.insteadOf`,
    GIT_CONFIG_VALUE_0: "https://github.com/",
    GIT_ALLOW_PROTOCOL: "file",
  };
  const originalEnv = Object.fromEntries(Object.keys(gitEnv).map((key) => [key, process.env[key]]));
  Object.assign(process.env, gitEnv);
  t.after(() => {
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const repos = new Map();
  const remote = (repo) => path.join(remotes, repo + ".git");
  function createRemote(repo, attributes) {
    git(root, "init", "-q", "--bare", "--initial-branch=main", "--template=", remote(repo));
    const info = { full_name: repo, default_branch: "main", ...attributes };
    repos.set(repo, info);
    return info;
  }

  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input);
    assert.equal(url.origin, "https://api.github.com");
    if (url.pathname === "/orgs/runstructure/repos" && init.method === "POST") {
      const { name, description, private: isPrivate, auto_init } = JSON.parse(init.body);
      assert.equal(isPrivate, true);
      assert.equal(auto_init, false);
      return Response.json(createRemote(`runstructure/${name}`, { description, private: isPrivate }), { status: 201 });
    }
    const route = /^\/repos\/(runstructure\/[^/]+)(?:\/(.*))?$/.exec(url.pathname);
    assert.ok(route, url.pathname);
    const [, repo, endpoint] = route;
    const info = repos.get(repo);
    if (!info) return Response.json({}, { status: 404 });
    if (!endpoint) return Response.json(info);
    const dir = remote(repo);
    if (endpoint === "git/ref/heads/main") {
      try {
        return Response.json({ object: { type: "commit", sha: git(dir, "rev-parse", "--verify", "main").trim() } });
      } catch {
        return Response.json({}, { status: 404 });
      }
    }
    if (endpoint.startsWith("git/trees/")) {
      const tree = git(dir, "ls-tree", "-rz", endpoint.split("/")[2]).split("\0").filter(Boolean).map((line) => {
        const [info, file] = line.split("\t");
        const [mode, type, sha] = info.split(" ");
        return { path: file, mode, type, sha };
      });
      return Response.json({ truncated: false, tree });
    }
    if (endpoint.startsWith("git/blobs/")) {
      const sha = endpoint.split("/")[2];
      return Response.json({ sha, encoding: "base64", content: Buffer.from(git(dir, "cat-file", "blob", sha)).toString("base64") });
    }
    if (endpoint.startsWith("compare/")) {
      const [before, after] = endpoint.split("/")[1].split("...");
      const files = git(dir, "diff", "--name-only", before, after).trim().split("\n")
        .map((filename) => ({ filename, status: "added" }));
      return Response.json({ status: "ahead", merge_base_commit: { sha: before }, files });
    }
    assert.fail(`Unexpected request ${url.pathname}`);
  });

  for (const { slug, dir, sha } of seeds) {
    await t.test(slug, async () => {
      const base = findForkBase(`runstructure/${slug}`);
      assert.equal(sha, base.seedSha);
      assert.equal(git(dir, "rev-parse", `refs/tags/${SEED_TAG}`).trim(), sha);
      structure(dir, "compile", "--write");
      assertChecked(dir);
      assert.equal(git(dir, "diff", "--name-only"), "", "compiling the seed preserves tracked canon");

      createRemote(base.repo, { private: true, description: null });
      const sourceRemote = remote(base.repo);
      git(dir, "push", "-q", sourceRemote, "main", `refs/tags/${SEED_TAG}`);

      // Advance main while retaining the tag so a fresh fork must fetch the pinned commit.
      const project = base.kind === "project";
      const blank = base.start === "blank";
      const department = slug === "sundial" ? "engineering" : slug === "alder-advisory" ? "advisory" : "guest-services";
      const upstreamFile = project ? "operations/fixture-shareable-update.md" : `departments/${department}/routines/fixture-shareable-update.md`;
      const upstreamRecord = project ? "records/fixture-upstream-update.md" : `departments/${department}/records/fixture-upstream-update.md`;
      let upstreamSha = sha;
      if (!blank) {
        mkdirSync(path.dirname(path.join(dir, upstreamFile)), { recursive: true });
        mkdirSync(path.dirname(path.join(dir, upstreamRecord)), { recursive: true });
        writeFileSync(path.join(dir, upstreamFile), `---\ntype: ${project ? "canon" : "routine"}\nstatus: draft\nowner: owner\nupdated: 2026-12-10\n---\n\n# Fixture Update\n\nReview recent outcome trends.\n`);
        writeFileSync(path.join(dir, upstreamRecord), "---\ntype: record\n---\n\nMarker: PRIVATE-UPSTREAM-FIXTURE.\n");
        git(dir, "add", upstreamFile, upstreamRecord);
        git(dir, "commit", "-qm", "Add a synthetic operating change and a synthetic record");
        upstreamSha = git(dir, "rev-parse", "HEAD").trim();
        git(dir, "push", "-q", sourceRemote, "main");
      }

      const answers = blank
        ? { client_name: `Example ${base.kind}`, owner_and_voice: "Irene · Plain and useful", about: "Confirm Genesis can start with these details." }
        : forkDefaultsForBase(base.repo);
      const { receipt, reused } = await createFork(config, base.repo, answers);
      assert.equal(reused, false);
      assert.equal(receipt.base_repo, base.repo);
      assert.equal(receipt.base_name, base.name);
      assert.equal(receipt.base_sha, sha);
      assert.equal(receipt.seed_sha, sha);
      assert.equal(receipt.check_errors, 0);
      assert.deepEqual(receipt.still_mentions_original, []);
      assert.deepEqual({
        playbook_count: receipt.playbook_count,
        identity_count: receipt.identity_count,
        private_count: receipt.skipped_private_count,
      }, base.counts);

      const destination = remote(receipt.fork_repo);
      assert.equal(git(destination, "rev-list", "--count", "main").trim(), "1");
      assert.throws(() => git(destination, "cat-file", "-e", sha));
      assert.throws(() => git(destination, "cat-file", "-e", upstreamSha));
      const seedPaths = git(dir, "ls-tree", "--name-only", "-r", sha).trim().split("\n");
      const forkPaths = git(destination, "ls-tree", "--name-only", "-r", "main").trim().split("\n");
      const excluded = seedPaths.filter((file) => !forkPaths.includes(file));
      assert.equal(excluded.length, receipt.skipped_private_count);
      assert.ok(excluded.every((file) => /\/fixture-/.test(file)));
      if (!blank) assert.ok(excluded.some((file) => file.split("/").includes("records")));
      assert.throws(() => git(destination, "grep", "-n", "PRIVATE-", "main"), { status: 1 });
      assert.ok(!forkPaths.includes(upstreamFile));
      for (const file of project ? ["README.md", "AGENTS.custom.md"] : IDENTITY_FILES) {
        assert.notEqual(git(destination, "show", `main:${file}`), git(dir, "show", `${sha}:${file}`));
      }
      assert.ok(git(destination, "show", project ? "main:README.md" : "main:company/mission.md").includes(answers.about));
      assert.ok(git(destination, "show", project ? "main:AGENTS.custom.md" : "main:company/people/owner.md").includes(answers.owner_and_voice));
      if (project) {
        assert.ok(forkPaths.includes("decisions.md"));
        assert.ok(forkPaths.includes("memory/README.md"));
        assert.ok(!forkPaths.some((file) => file.startsWith("company/")));
        const overview = git(destination, "show", "main:README.md");
        for (const [label, file] of base.readmeLinks) {
          assert.ok(forkPaths.includes(file));
          assert.ok(overview.includes(`[${label}](${file})`));
        }
      }
      assert.equal(parse(git(destination, "show", "main:structure.yml")).name, answers.client_name);
      const manifest = JSON.parse(git(destination, "show", `main:${MANIFEST_PATH}`));
      assert.equal(manifest.base_repo, base.repo);
      assert.equal(manifest.base_tag, SEED_TAG);
      assert.equal(manifest.base_commit, sha);
      assert.equal(manifest.seed_commit, sha);
      const anotherBase = forkBases.find((entry) => entry.repo !== base.repo && entry.repo !== forkBases[0].repo);
      const swapped = { ...manifest, base_repo: anotherBase.repo, base_commit: anotherBase.seedSha, seed_commit: anotherBase.seedSha };
      assert.throws(() => parseManifest(config, receipt.fork_repo, repos.get(receipt.fork_repo), JSON.stringify(swapped)), /Unrecognized fork provenance/);
      const checkout = path.join(root, `fork-${slug}`);
      git(root, "clone", "-q", destination, checkout);
      assertChecked(checkout);
      const schedule = structure(checkout, "routine", "list");
      for (const routine of forkPaths.filter((file) => file.includes("/routines/"))) {
        assert.ok(schedule.split("\n").some((line) => line.includes(routine) && / active +\S+(?: \S+){4} +built-in /u.test(line)), routine);
      }
      t.diagnostic(`${base.repo} ${SEED_TAG} ${sha} → ${receipt.fork_commit_sha}: ${receipt.playbook_count} playbook, ${receipt.identity_count} identity, ${receipt.skipped_private_count} excluded`);

      const update = await getUpdate(config, receipt.fork_repo);
      assert.equal(update.base_repo, base.repo);
      assert.equal(update.base_sha, upstreamSha);
      assert.equal(update.fork_sha, receipt.fork_commit_sha);
      if (blank) {
        assert.equal(update.up_to_date, true);
        return;
      }
      assert.equal(update.skipped_private_count, 1);
      assert.deepEqual(update.changed_runs_files.map(({ path }) => path), [upstreamFile]);
      const approval = {
        fork_repo: receipt.fork_repo,
        expected_base_sha: update.base_sha,
        expected_fork_sha: update.fork_sha,
      };
      assert.equal((await applyUpdate(config, { ...approval, expected_base_sha: sha })).status, "stale");
      let expectedForkSha = approval.expected_fork_sha;
      if (!project) {
        const pack = await installPack(config, { fork_repo: receipt.fork_repo, pack_id: "team-onboarding" });
        assert.equal(pack.status, "installed");
        assert.equal(pack.receipt.base_name, base.name);
        assert.equal(pack.receipt.seed_sha, sha);
        assert.equal((await applyUpdate(config, approval)).status, "stale");
        expectedForkSha = pack.receipt.fork_commit_sha;
      }
      const applied = await applyUpdate(config, { ...approval, expected_fork_sha: expectedForkSha });
      assert.equal(applied.status, "applied");
      assert.equal(applied.ledger.upstream_records_added, 0);
      assert.deepEqual(applied.ledger.applied_files, [upstreamFile]);
      const revised = JSON.parse(git(destination, "show", `main:${MANIFEST_PATH}`));
      assert.equal(revised.base_commit, upstreamSha);
      assert.equal(revised.seed_commit, sha);
      assert.deepEqual(revised.pack_ids, project ? [] : ["team-onboarding"]);
      assert.throws(() => git(destination, "grep", "-n", "PRIVATE-", "main"), { status: 1 });
    });
  }
});
