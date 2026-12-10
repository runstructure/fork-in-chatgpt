import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { loadConfig } from "../src/config.ts";
import { DEMO_BASE_REPO } from "../src/fork/bases.ts";
import { classifyFile } from "../src/fork/classify.ts";
import { createFork } from "../src/fork/fork.ts";
import { getBaseChanges } from "../src/fork/github_compare.ts";
import { IDENTITY_FILES } from "../src/fork/identity.ts";
import { applyUpdateOutputSchema, forkAnswerDefaults, forkReceiptSchema, getUpdateOutputSchema } from "../src/fork/types.ts";
import { applyUpdate, getForkProvenance, getUpdate } from "../src/fork/update.ts";

test("only explicit YAML declarations and exact framework paths can be shared", () => {
  const example = (header: string) => `---\n${header}\n---\n# A routine\n`;
  const doc = "routines/example.md";
  assert.equal(classifyFile(doc, '\ufeff---\r\n"type": "routine" # note\r\n---\r\nRun this.'), "runs");
  assert.equal(classifyFile(doc, example('{type: routine}')), "runs");
  assert.equal(classifyFile("company/mission.md", example("type: canon\nrung: identity")), "identity");
  assert.equal(classifyFile("SKILL.md", example("name: good-skill\ndescription: A skill.")), "runs");
  assert.equal(classifyFile("skills/good-skill/SKILL.md", example("name: good-skill\ndescription: A skill.")), "runs");
  assert.equal(classifyFile("departments/clients/manifest.yml", "name: clients"), "runs");
  assert.equal(classifyFile(".githooks/pre-commit", "#!/bin/sh\n"), "runs");
  assert.equal(classifyFile(".agents/skills/good-skill/SKILL.md", "# Derived"), "generated");
  for (const header of [
    "note: |\n  type: routine", "nested:\n  type: routine", "type: routine\n\"type\": record",
    "type: &t routine\nlabel: *t", "type: !!str routine", "type: [routine]", "type: unknown",
    "type: routine\nrung: private", "type: routine\nprivate: true", "type: routine\nmalformed: [",
    "<<: {type: routine}",
  ]) {
    assert.equal(classifyFile(doc, example(header)), "private", header);
  }
  for (const file of [
    "records/SKILL.md", "departments/clients/records/example.md", "docs/AGENTS.custom.md",
    "foo/SKILL.md", ".githooks/nested/pre-commit", "../routines/example.md", "a/.git/example.md",
  ]) {
    assert.equal(classifyFile(file, example("name: dubious\ndescription: No.")), "private", file);
  }
  assert.equal(classifyFile(doc, "---\ntype: routine"), "private");
  assert.equal(classifyFile("AGENTS.custom.md", example("type: record")), "private");
  assert.equal(classifyFile(doc, example("type: routine"), "120000"), "private");
  assert.equal(classifyFile(doc, example("type: routine"), "160000"), "private");
});

function git(dir: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
    cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  });
}

async function write(dir: string, file: string, content: string) {
  const target = path.join(dir, file);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
}

function commit(dir: string): string {
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "Private raw commit message");
  return git(dir, "rev-parse", "HEAD").trim();
}

const routine = (body: string) => `---\ntype: routine\n---\n\n# Routine\n\n${body}\n`;
const weekly = "routines/weekly-client-update.md";
const edited = "routines/monday-schedule-audit.md";
const privatePath = "departments/clients/records/private-patient.md";
const typedPrivate = "departments/clients/private-client-file.md";
const unchangedPrivate = "departments/clients/internal-form.md";
const oak = "runstructure/oak-ridge-physio";

test("fork and updates isolate history, route only approved content, and preserve local edits", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "structure-fork-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const remotes = path.join(root, "remotes");
  await fs.mkdir(path.join(remotes, "runstructure"), { recursive: true });
  const envKeys = ["GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0", "GIT_ALLOW_PROTOCOL"] as const;
  const saved = envKeys.map((key) => [key, process.env[key]] as const);
  Object.assign(process.env, {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `url.file://${remotes}/.insteadOf`,
    GIT_CONFIG_VALUE_0: "https://github.com/",
    GIT_ALLOW_PROTOCOL: "file",
  });
  t.after(() => {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const cli = path.join(root, "structure");
  const cliBody = [
    "#!/bin/sh", 'if [ "$1" = compile ]; then',
    '  printf "# Compiled\\n" > AGENTS.md', "else",
    "  printf '{\"counts\":{\"error\":0}}\\n'", "fi",
  ].join("\n");
  await fs.writeFile(cli, cliBody, { mode: 0o755 });
  const config = {
    ...loadConfig({}),
    githubToken: "fixture-token",
    githubWebhookSecret: "fixture-secret",
    workDir: path.join(root, "work"),
    structureBin: cli,
  };
  const source = path.join(root, "base");
  await fs.mkdir(source);
  git(source, "init", "-qb", "main", "--template=");
  for (const file of IDENTITY_FILES) await write(source, file, "---\ntype: canon\nrung: identity\n---\nOld company identity\n");
  await write(source, "structure.yml", "version: 1\nname: Bright Smile Dental\n");
  await write(source, "AGENTS.custom.md", "# Shared norms\n");
  await write(source, "AGENTS.md", "# Generated private text\n");
  await write(source, weekly, routine("Today we audited the schedule."));
  await write(source, edited, routine("Run the schedule audit early."));
  await write(source, "routines/mention.md", routine("Bright Smile Dental uses this rule."));
  await write(source, privatePath, "---\ntype: record\n---\nPrivate patient information\n");
  await write(source, typedPrivate, "---\ntype: meeting\n---\nPrivate comment\n");
  await write(source, unchangedPrivate, "---\ntype: record\n---\nAn unchanged private form.\n");
  await fs.symlink("weekly-client-update.md", path.join(source, "routines/symlink.md"));
  const seed = commit(source);
  git(source, "tag", "seed-v1");

  const descriptions = new Map<string, { description: string | null; private: boolean }>();
  const remote = (repo: string) => path.join(remotes, repo + ".git");
  function makeRemote(repo: string, description: string | null, isPrivate: boolean) {
    git(remotes, "init", "-q", "--bare", "--initial-branch=main", "--template=", remote(repo));
    descriptions.set(repo, { description, private: isPrivate });
    return remote(repo);
  }
  makeRemote(DEMO_BASE_REPO, null, false);
  git(source, "push", "-q", remote(DEMO_BASE_REPO), "main");
  const collision = makeRemote("runstructure/maple-vet", "Unrelated repo", true);
  const oakCheckout = path.join(root, "oak");
  await fs.mkdir(oakCheckout);
  git(oakCheckout, "init", "-qb", "main", "--template=");
  await write(oakCheckout, weekly, routine("Today we audited the schedule."));
  await write(oakCheckout, ".structure/fork.json", JSON.stringify({
    base_repo: DEMO_BASE_REPO, base_commit: seed, base_tag: "seed-v1", forked_at: "2026-12-10T17:54:00Z",
    bands: { runs: 28, identity: 5, excluded_private: 6 },
  }));
  commit(oakCheckout);
  git(oakCheckout, "push", "-q", makeRemote(oak, null, false), "main");

  const requests: string[] = [];
  let loseCreationResponse = true;
  let omitCompareChange = false;
  let moveBaseAfterReads = 0;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.origin, "https://api.github.com");
    requests.push(`${init.method ?? "GET"} ${url.pathname}`);
    if (url.pathname === "/orgs/runstructure/repos" && init.method === "POST") {
      const body = JSON.parse(String(init.body));
      assert.equal(body.name, "maple-vet-2");
      assert.equal(body.private, true);
      assert.equal(body.auto_init, false);
      const repo = `runstructure/${body.name}`;
      makeRemote(repo, body.description, true);
      if (loseCreationResponse) {
        loseCreationResponse = false;
        throw new Error("Test connection failed after repository creation.");
      }
      return json({ full_name: repo, default_branch: "main", ...descriptions.get(repo) }, 201);
    }
    const route = /^\/repos\/(runstructure\/[^/]+)(?:\/(.*))?$/.exec(url.pathname);
    assert.ok(route);
    const [, repo, endpoint] = route;
    const dir = remote(repo);
    const data = descriptions.get(repo);
    if (!data) return json({ message: "Repository not found." }, 404);
    if (!endpoint) return json({ full_name: repo, default_branch: "main", ...data });
    if (endpoint === "commits/seed-v1") return json({ sha: seed });
    if (endpoint === "git/ref/heads/main") {
      if (repo === DEMO_BASE_REPO && moveBaseAfterReads > 0 && --moveBaseAfterReads === 0) {
        git(source, "push", "-q", remote(DEMO_BASE_REPO), "main");
      }
      try {
        return json({ object: { type: "commit", sha: git(dir, "rev-parse", "--verify", "refs/heads/main").trim() } });
      } catch {
        return json({ message: "No ref." }, 404);
      }
    }
    if (endpoint.startsWith("git/trees/")) {
      const tree = git(dir, "ls-tree", "-rz", endpoint.split("/")[2]).split("\0").filter(Boolean).map((line) => {
        const [info, file] = line.split("\t");
        const [mode, type, sha] = info.split(" ");
        return { path: file, mode, type, sha };
      });
      return json({ truncated: false, tree });
    }
    if (endpoint.startsWith("git/blobs/")) {
      const sha = endpoint.split("/")[2];
      assert.notEqual(sha, git(source, "rev-parse", `${seed}:${privatePath}`).trim(), "private record directory need not be read");
      return json({ sha, encoding: "base64", content: Buffer.from(git(dir, "cat-file", "blob", sha)).toString("base64") });
    }
    if (endpoint.startsWith("compare/")) {
      const [before, after] = endpoint.split("/")[1].split("...");
      const entries = git(dir, "diff", "--name-status", "-z", "-M", before, after).split("\0");
      const files = [];
      while (entries[0]) {
        const status = entries.shift();
        const file = entries.shift();
        if (status?.startsWith("R")) files.push({ filename: entries.shift(), previous_filename: file, status: "renamed" });
        else files.push({
          filename: file, status: ({ A: "added", M: "modified", D: "removed", T: "changed" } as Record<string, string>)[status!],
          patch: "+ RAW PRIVATE PATCH",
        });
      }
      if (omitCompareChange) files.pop();
      return json({ status: "ahead", merge_base_commit: { sha: before }, files, commits: [{ message: "RAW PRIVATE COMMIT MESSAGE" }] });
    }
    throw new Error(`Unexpected mock request ${endpoint}`);
  });

  const initialNetworkCount = requests.length;
  await assert.rejects(createFork(config, "unrelated/secret-repo", forkAnswerDefaults), /^Error: Could not create the demo fork\.$/);
  await assert.rejects(getUpdate(config, "external/secret-repo"), /^Error: Could not inspect updates for the demo fork\.$/);
  assert.equal(requests.length, initialNetworkCount);
  await assert.rejects(createFork({ ...config, structureBin: "/bin/false" }, DEMO_BASE_REPO, forkAnswerDefaults));
  assert.equal(requests.some((request) => request.startsWith("POST ")), false);

  await assert.rejects(createFork(config, DEMO_BASE_REPO, forkAnswerDefaults), /^Error: Could not create the demo fork\.$/);
  const created = await createFork(config, DEMO_BASE_REPO, forkAnswerDefaults);
  assert.equal(created.reused, false);
  const receipt = forkReceiptSchema.parse(created.receipt);
  assert.equal(receipt.fork_repo, "runstructure/maple-vet-2");
  assert.equal(receipt.playbook_count, 5);
  assert.equal(receipt.identity_count, 5);
  assert.equal(receipt.skipped_private_count, 4);
  assert.deepEqual(receipt.still_mentions_original, ["routines/mention.md"]);
  assert.equal(requests.filter((request) => request.startsWith("POST ")).length, 1);
  assert.deepEqual(await createFork(config, DEMO_BASE_REPO, forkAnswerDefaults), { receipt, reused: true });
  assert.throws(() => git(collision, "rev-parse", "--verify", "HEAD"));
  const destination = remote(receipt.fork_repo);
  assert.equal(git(destination, "rev-list", "--count", "main").trim(), "1");
  assert.throws(() => git(destination, "cat-file", "-e", seed));
  assert.ok(git(destination, "show", "main:company/mission.md").includes(forkAnswerDefaults.about));
  assert.match(git(destination, "show", "main:company/mission.md"), /^updated: \d{4}-\d{2}-\d{2}$/m);
  assert.ok(git(destination, "show", "main:structure.yml").includes("name: Maple Vet Clinic"));
  assert.ok(git(destination, "show", "main:AGENTS.md").includes("Compiled"));
  assert.doesNotMatch(git(destination, "ls-tree", "-r", "--name-only", "main"), /private-patient|private-client-file|internal-form|symlink/);
  assert.deepEqual(await getForkProvenance(config, oak), { base_repo: DEMO_BASE_REPO, base_commit: seed, fork_repo: oak });
  await assert.rejects(getForkProvenance(config, "runstructure/maple-vet"), /^Error: Could not verify the demo fork\.$/);

  await write(source, privatePath, "---\ntype: record\n---\nLater patient information\n");
  const recordsHead = commit(source);
  git(source, "push", "-q", remote(DEMO_BASE_REPO), "main");
  const privateOnly = await getBaseChanges(config, DEMO_BASE_REPO, seed, recordsHead);
  assert.deepEqual(privateOnly.changed_runs_files, []);
  assert.equal(privateOnly.skipped_private_count, 1);
  assert.equal((await getUpdate(config, receipt.fork_repo)).up_to_date, true);

  await write(source, weekly, routine("Open with the number that moved most."));
  await write(source, "routines/private-reference.md", routine(`Read ${privatePath}.`));
  await write(source, "routines/other-reference.md", routine(`Read ${path.basename(unchangedPrivate)}.`));
  await write(source, edited, routine("Audit first thing Monday."));
  await write(source, typedPrivate, routine("This was previously private."));
  await write(source, "structure.yml", "version: 1\nname: New Upstream Name\n# Approved shared config\n");
  const baseHead = commit(source);
  git(source, "push", "-q", remote(DEMO_BASE_REPO), "main");
  const summary = await getBaseChanges(config, DEMO_BASE_REPO, seed, baseHead);
  assert.equal(summary.base_files_pushed, 7);
  assert.equal(summary.skipped_private_count, 4);
  assert.deepEqual(summary.changed_runs_files, [edited, weekly, "structure.yml"]);
  omitCompareChange = true;
  await assert.rejects(getBaseChanges(config, DEMO_BASE_REPO, seed, baseHead), /^Error: Could not inspect the upstream demo change\.$/);
  omitCompareChange = false;

  const updates = getUpdateOutputSchema.parse(await getUpdate(config, receipt.fork_repo));
  assert.equal(updates.base_sha, baseHead);
  assert.equal(updates.fork_sha, receipt.fork_commit_sha);
  assert.ok(updates.changed_runs_files.find(({ path: file }) => file === weekly)?.diff_lines.includes("+ Open with the number that moved most."));
  assert.doesNotMatch(JSON.stringify(updates), /private-patient|private-client-file|internal-form|RAW PRIVATE|New Upstream Name|type: routine/);

  const local = path.join(root, "local");
  git(root, "clone", "-q", destination, local);
  await write(local, edited, routine("Keep Maple Vet’s local calendar."));
  const localHead = commit(local);
  git(local, "push", "-q", destination, "main");
  const request = { fork_repo: receipt.fork_repo, expected_base_sha: baseHead, expected_fork_sha: receipt.fork_commit_sha };
  const stale = applyUpdateOutputSchema.parse(await applyUpdate(config, request));
  assert.equal(stale.status, "stale");
  assert.equal(stale.update?.fork_sha, localHead);
  assert.equal(stale.update?.changed_runs_files.find(({ path: file }) => file === edited)?.disposition, "skipped_local_edit");
  assert.equal(git(destination, "rev-parse", "main").trim(), localHead);
  const approved = { ...request, expected_fork_sha: localHead };
  assert.equal((await applyUpdate({ ...config, githubToken: null }, approved)).status, "blocked");
  git(source, "commit", "--allow-empty", "-qm", "Another upstream commit during approval");
  const newBaseHead = git(source, "rev-parse", "HEAD").trim();
  moveBaseAfterReads = 2;
  const staleBase = applyUpdateOutputSchema.parse(await applyUpdate(config, approved));
  assert.equal(staleBase.status, "stale");
  assert.equal(staleBase.update?.base_sha, newBaseHead);
  assert.equal(git(destination, "rev-parse", "main").trim(), localHead);
  const refreshedApproval = { ...approved, expected_base_sha: newBaseHead };
  const applied = applyUpdateOutputSchema.parse(await applyUpdate(config, refreshedApproval, {
    forks_notified_count: 2, other_forks_notified: [oak],
  }));
  assert.equal(applied.status, "applied");
  assert.deepEqual(applied.ledger?.applied_files, [weekly, "structure.yml"]);
  assert.deepEqual(applied.ledger?.skipped_local_edits, [edited]);
  assert.deepEqual(applied.ledger?.other_forks_notified, [oak]);
  assert.equal(git(destination, "rev-list", "--count", "main").trim(), "3");
  assert.ok(git(destination, "show", `main:${edited}`).includes("Keep Maple Vet’s local calendar."));
  assert.ok(git(destination, "show", `main:${weekly}`).includes("Open with the number that moved most."));
  assert.throws(() => git(destination, "show", "main:routines/private-reference.md"));
  assert.throws(() => git(destination, "show", "main:routines/other-reference.md"));
  assert.ok(git(destination, "show", "main:structure.yml").includes("name: Maple Vet Clinic"));
  assert.equal((await applyUpdate(config, refreshedApproval)).status, "up_to_date");
  assert.equal(git(destination, "rev-list", "--count", "main").trim(), "3");
});
