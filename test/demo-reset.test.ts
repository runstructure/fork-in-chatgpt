import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { resetDemo } from "../scripts/demo-reset.mjs";
import {
  DEMO_BASE_SEED_SHA, DEMO_REFERENCE_FORK, DEMO_REFERENCE_FORK_SHA, DEMO_REHEARSAL_FORK,
} from "../src/demo/fixtures.ts";
import { DEMO_BASE_REPO } from "../src/fork/bases.ts";

const rehearsalHead = "d".repeat(40);
const purgeEndpoint = "https://mcp.runstructure.com/demo/purge-subscription";
const repoEndpoint = `https://api.github.com/repos/${DEMO_REHEARSAL_FORK}`;

function fakeResetEndpoints(
  t: TestContext,
  overrides: { manifestFork?: string; moveFork?: boolean; denyPurge?: boolean } = {},
) {
  const writes: Array<{ method: string; url: string; body: unknown }> = [];
  let rehearsalReads = 0;
  t.mock.method(console, "log", () => {});
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    const method = options.method ?? "GET";
    if (method !== "GET") {
      writes.push({ method, url, body: options.body && JSON.parse(String(options.body)) });
      if (url === purgeEndpoint && method === "POST") {
        assert.equal(new Headers(options.headers).get("Authorization"), "Bearer phone-token");
        return new Response(null, { status: overrides.denyPurge ? 401 : 204 });
      }
      assert.equal(url, repoEndpoint);
      assert.equal(method, "DELETE");
      return new Response(null, { status: 204 });
    }

    if (url === repoEndpoint) {
      return Response.json({ full_name: DEMO_REHEARSAL_FORK, default_branch: "main", id: 123 });
    }
    if (url === `${repoEndpoint}/contents/.structure/fork.json?ref=${rehearsalHead}`) {
      return Response.json({
        type: "file",
        encoding: "base64",
        content: Buffer.from(JSON.stringify({
          fork_repo: overrides.manifestFork ?? DEMO_REHEARSAL_FORK,
          base_repo: DEMO_BASE_REPO,
          base_tag: "seed-v1",
          base_commit: DEMO_BASE_SEED_SHA,
        })).toString("base64"),
      });
    }

    const ref = (name: string, sha: string) => Response.json({
      ref: `refs/${name}`, object: { type: "commit", sha },
    });
    const root = "https://api.github.com/repos";
    if (url === `${root}/${DEMO_BASE_REPO}/git/ref/tags/seed-v1`) return ref("tags/seed-v1", DEMO_BASE_SEED_SHA);
    if (url === `${root}/${DEMO_BASE_REPO}/git/ref/heads/main`) return ref("heads/main", DEMO_BASE_SEED_SHA);
    if (url === `${root}/${DEMO_REFERENCE_FORK}/git/ref/heads/main`) return ref("heads/main", DEMO_REFERENCE_FORK_SHA);
    assert.equal(url, `${repoEndpoint}/git/ref/heads/main`);
    rehearsalReads += 1;
    return ref("heads/main", overrides.moveFork && rehearsalReads > 1 ? "e".repeat(40) : rehearsalHead);
  });
  return writes;
}

test("reset preflight verifies the rehearsal manifest and performs no writes", async (t) => {
  const writes = fakeResetEndpoints(t);
  await resetDemo(false, "github-token", undefined);
  assert.deepEqual(writes, []);
});

test("reset purges and deletes only the exact verified rehearsal fork", async (t) => {
  const writes = fakeResetEndpoints(t);
  await resetDemo(true, "github-token", "phone-token");
  assert.deepEqual(writes, [
    { method: "POST", url: purgeEndpoint, body: { fork_repo: DEMO_REHEARSAL_FORK } },
    { method: "DELETE", url: repoEndpoint, body: undefined },
  ]);
});

test("reset rejects a different fork manifest before performing writes", async (t) => {
  const writes = fakeResetEndpoints(t, { manifestFork: DEMO_REFERENCE_FORK });
  await assert.rejects(resetDemo(true, "github-token", "phone-token"), /expected demo fork manifest/);
  assert.deepEqual(writes, []);
});

test("failed purge and moved fork both stop the reset before deletion", async (t) => {
  for (const [overrides, error] of [
    [{ denyPurge: true }, /purge failed \(HTTP 401\)/],
    [{ moveFork: true }, /fork moved after verification/],
  ] as const) {
    await t.test(String(error), async (subtest) => {
      const writes = fakeResetEndpoints(subtest, overrides);
      await assert.rejects(resetDemo(true, "github-token", "phone-token"), error);
      assert.deepEqual(writes.map((write) => write.method), ["POST"]);
    });
  }
});
