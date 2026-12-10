import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const source = new URL("../fixtures/companies/", import.meta.url);
const seedDate = "2026-12-10T20:00:00Z";

function git(dir, ...args) {
  return execFileSync("git", [
    "-c", "core.hooksPath=/dev/null", "-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false",
    ...args,
  ], { cwd: dir, encoding: "utf8", env: {
    ...process.env,
    GIT_AUTHOR_NAME: "Structure Fixtures",
    GIT_AUTHOR_EMAIL: "fixtures@example.invalid",
    GIT_COMMITTER_NAME: "Structure Fixtures",
    GIT_COMMITTER_EMAIL: "fixtures@example.invalid",
    GIT_AUTHOR_DATE: seedDate,
    GIT_COMMITTER_DATE: seedDate,
  } }).trim();
}

export function prepareCompanySeeds(root) {
  mkdirSync(root, { recursive: true });
  return readdirSync(source).sort().map((slug) => {
    const dir = path.resolve(root, slug);
    mkdirSync(dir);
    cpSync(fileURLToPath(new URL(`${slug}/`, source)), dir, { recursive: true });
    git(dir, "init", "-q", "--object-format=sha1", "--initial-branch=main", "--template=");
    git(dir, "add", "--all", "--force");
    git(dir, "commit", "-qm", `Seed Structure playbook for ${slug}`);
    git(dir, "tag", "seed-v1");
    return { slug, dir, sha: git(dir, "rev-parse", "HEAD") };
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.argv[2];
  if (!root) throw new Error("Pass a local output directory for the fixture Git repositories.");
  for (const { slug, sha } of prepareCompanySeeds(root)) {
    console.log(`runstructure/${slug} refs/tags/seed-v1 ${sha}`);
  }
}
