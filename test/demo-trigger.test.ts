import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { loadConfig } from "../src/config.ts";
import { handleDemoTrigger } from "../src/demo/trigger.ts";
import { DEMO_BASE_REPO } from "../src/fork/bases.ts";

const firstHead = "a".repeat(40);
const mixedSha = "b".repeat(40);
const nextHead = "c".repeat(40);
const body = { base_repo: DEMO_BASE_REPO };
const config = loadConfig({ GITHUB_TOKEN: "test-github-token" });
const routine = "---\ntype: routine\n---\n\n# Weekly Client Update\n\n## Steps\n\n1. Review plans.\n";
const improvement = "Open with the single number that moved most this week.";

type Addition = { path: string; contents: string };
type Mutation = {
  branch: { repositoryNameWithOwner: string; refName: string };
  expectedHeadOid: string;
  message: { headline: string };
  fileChanges: { additions: Addition[] };
};

function fakeGitHub(t: TestContext, options: { loseResponse?: boolean; forceConflict?: boolean } = {}) {
  let head = firstHead;
  let pushed: Mutation | undefined;
  let attempted = 0;
  let reads = 0;
  t.mock.method(globalThis, "fetch", async (url: string, request: RequestInit) => {
    assert.equal(url, "https://api.github.com/graphql");
    assert.equal(request.method, "POST");
    const { query, variables } = JSON.parse(String(request.body));
    if (query.includes("mutation DemoCommit")) {
      attempted += 1;
      const input: Mutation = variables.input;
      if (options.forceConflict) head = nextHead;
      if (input.expectedHeadOid !== head) {
        return Response.json({ errors: [{ message: "Ref advanced near a private path" }] });
      }
      pushed = input;
      head = mixedSha;
      if (options.loseResponse) throw new Error("socket closed after GitHub committed");
      return Response.json({ data: { createCommitOnBranch: { commit: { oid: mixedSha } } } });
    }

    assert.match(query, /query DemoBranch/);
    reads += 1;
    const blob = (text: string) => ({ object: { text, isTruncated: false } });
    const additions = pushed?.fileChanges.additions;
    const decode = (item: Addition) => Buffer.from(item.contents, "base64").toString("utf8");
    const data = {
      repository: {
        nameWithOwner: DEMO_BASE_REPO,
        ref: {
          target: {
            oid: head,
            routine: blob(additions ? decode(additions[0]) : routine),
            record: additions ? blob(decode(additions[1])) : null,
            history: { nodes: pushed ? [{ oid: mixedSha, messageHeadline: pushed.message.headline }] : [] },
          },
        },
      },
    };
    return Response.json({
      data,
      errors: additions ? [] : [{
        type: "NOT_FOUND",
        path: ["repository", "ref", "target", "record"],
        message: "File path omitted by the handler",
      }],
    });
  });

  return {
    get pushed() { return pushed; },
    get reads() { return reads; },
    get attempted() { return attempted; },
    advance() { head = nextHead; },
  };
}

test("the phone trigger writes exactly two files to the allowlisted branch in one atomic commit", async (t) => {
  const remote = fakeGitHub(t);
  const result = await handleDemoTrigger(config, body);
  assert.deepEqual(result, {
    commit_sha: mixedSha,
    commit_url: `https://github.com/${DEMO_BASE_REPO}/commit/${mixedSha}`,
    status: "pushed",
  });
  assert.equal(remote.attempted, 1);
  assert.deepEqual(remote.pushed?.branch, {
    repositoryNameWithOwner: DEMO_BASE_REPO,
    refName: "refs/heads/main",
  });
  assert.equal(remote.pushed?.expectedHeadOid, firstHead);
  const additions = remote.pushed?.fileChanges.additions ?? [];
  assert.equal(additions.length, 2);
  assert.equal(additions[0].path, "routines/weekly-client-update.md");
  assert.equal(Buffer.from(additions[0].contents, "base64").toString(),
    routine.replace("## Steps\n\n", `## Steps\n\n${improvement}\n\n`));
  assert.match(additions[1].path, /^departments\/clients\/records\/.+\.md$/);
  assert.match(Buffer.from(additions[1].contents, "base64").toString(), /^---\ntype: record\n/);

  remote.advance();
  assert.deepEqual(await handleDemoTrigger(config, body), { ...result, status: "already_pushed" });
  assert.equal(remote.attempted, 1);
});

test("simultaneous taps return the same receipt and create just one commit", async (t) => {
  const remote = fakeGitHub(t);
  const results = await Promise.all([handleDemoTrigger(config, body), handleDemoTrigger(config, body)]);
  assert.deepEqual(results.map((result) => result.commit_sha), [mixedSha, mixedSha]);
  assert.deepEqual(results.map((result) => result.status).sort(), ["already_pushed", "pushed"]);
  assert.equal(remote.attempted, 2);
});

test("a lost push response is resolved by reading the committed marker", async (t) => {
  const remote = fakeGitHub(t, { loseResponse: true });
  assert.equal((await handleDemoTrigger(config, body)).status, "already_pushed");
  assert.equal(remote.attempted, 1);
  assert.equal(remote.reads, 2);
});

test("unexpected branch movement reports only a safe conflict", async (t) => {
  const remote = fakeGitHub(t, { forceConflict: true });
  await assert.rejects(handleDemoTrigger(config, body), {
    status: 409,
    message: "The demo branch moved. Try the shortcut again.",
  });
  assert.equal(remote.pushed, undefined);
});

test("invalid or disabled requests never reach GitHub", async (t) => {
  const remote = fakeGitHub(t);
  for (const invalid of [null, {}, { base_repo: "other/fixture" }, { ...body, branch: "custom" }]) {
    await assert.rejects(handleDemoTrigger(config, invalid), { status: 400 });
  }
  await assert.rejects(handleDemoTrigger(loadConfig({}), body), { status: 503 });
  assert.equal(remote.reads, 0);
  assert.equal(remote.attempted, 0);
});
