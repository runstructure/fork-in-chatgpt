import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { loadConfig } from "../src/config.ts";
import { signStandardWebhook } from "../src/events/webhook.ts";
import { DEMO_BASE_REPO, DEMO_BASE_SEED_SHA, forkBases } from "../src/fork/bases.ts";
import { FORK_FORM_PRESENTATION, forkAnswerDefaults, listForkableOutputSchema } from "../src/fork/types.ts";
import type { ForkOperations } from "../src/fork_runtime.ts";
import { createHostedMcpApp } from "../src/server.ts";

async function startTestServer(
  overrides: Record<string, string> = {},
  options?: Parameters<typeof createHostedMcpApp>[1],
) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "structure-mcp-test-"));
  const config = loadConfig({
    ...process.env,
    PORT: "0",
    HOST: "127.0.0.1",
    DATA_DIR: dataDir,
    ALLOW_PRIVATE_CALLBACKS: "1",
    GITHUB_TOKEN: "",
    GITHUB_WEBHOOK_SECRET: "test-gh-secret",
    ...overrides,
  });
  const app = createHostedMcpApp(config, options);
  await new Promise<void>((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const addr = app.server.address();
  assert(addr && typeof addr === "object");
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    app,
    baseUrl,
    dataDir,
    cleanup: async () => {
      await app.close();
      await fs.rm(dataDir, { recursive: true, force: true });
    },
  };
}

async function mcpPost(baseUrl: string, body: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json: unknown = null;
  if (text.trim().startsWith("{")) {
    json = JSON.parse(text);
  } else {
    // Parse SSE data line if response upgraded to SSE
    const dataLine = text
      .split("\n")
      .find((line) => line.startsWith("data: "));
    if (dataLine) json = JSON.parse(dataLine.slice("data: ".length));
  }
  return { status: res.status, json, text, headers: res.headers };
}

test("GET /health reports status, structure CLI, and registered events", async () => {
  const { baseUrl, cleanup } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.ok, true);
    assert.equal(body.service, "structure-hosted-mcp");
    assert.deepEqual(body.events, ["company.push", "base.updated"]);
    assert.deepEqual(body.subscriptions, []);
  } finally {
    await cleanup();
  }
});

test("MCP initialize, tools/list, and events/list work over Streamable HTTP", async () => {
  const { baseUrl, cleanup } = await startTestServer();
  try {
    const init = await mcpPost(baseUrl, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "test-client", version: "1.0.0" },
      },
    });
    assert.equal(init.status, 200);
    const initRes = init.json as { result?: { capabilities?: Record<string, unknown> } };
    assert.ok(initRes.result?.capabilities?.tools);
    assert.ok(initRes.result?.capabilities?.events);

    const tools = await mcpPost(baseUrl, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
      params: {},
    });
    assert.equal(tools.status, 200);
    const toolList = (tools.json as {
      result: { tools: Array<{
        name: string;
        inputSchema: { properties: Record<string, unknown> };
        outputSchema?: object;
        annotations?: Record<string, boolean>;
        _meta?: {
          ui?: { resourceUri?: string; visibility?: string[] };
          "openai/ui"?: { entrypoints?: Array<{ type: string }> };
        };
      }> };
    }).result.tools;
    assert.deepEqual(toolList.map((tool) => tool.name).sort(), [
      "check", "draft_engagement_kickoff", "explore.open", "fork", "genesis.open", "list_forkable",
      "propose", "review_engagement_deliverable", "status",
    ]);
    for (const [name, inputs] of [
      ["draft_engagement_kickoff", []],
      ["review_engagement_deliverable", ["revision"]],
    ] as const) {
      const tool = toolList.find((entry) => entry.name === name);
      assert.ok(tool?.outputSchema);
      assert.deepEqual(Object.keys(tool.inputSchema.properties), inputs);
      assert.deepEqual(tool.annotations, {
        readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false,
      });
    }
    const forkTool = toolList.find((tool) => tool.name === "fork");
    assert.ok(forkTool?.outputSchema);
    assert.deepEqual(Object.keys(forkTool.inputSchema.properties), ["base_repo"]);
    assert.equal(forkTool._meta?.ui?.resourceUri, "ui://structure/fork-panel");
    const listTool = toolList.find((tool) => tool.name === "list_forkable");
    assert.ok(listTool?.outputSchema);
    assert.deepEqual(listTool._meta?.ui, { resourceUri: "ui://structure/v2/explore/catalog" });
    const genesisTool = toolList.find((tool) => tool.name === "genesis.open");
    assert.ok(genesisTool?.outputSchema);
    assert.deepEqual(genesisTool._meta?.ui, { resourceUri: "ui://structure/v2/explore/start", visibility: ["model", "app"] });
    const exploreTool = toolList.find((tool) => tool.name === "explore.open");
    assert.ok(exploreTool?.outputSchema);
    assert.deepEqual(exploreTool._meta?.ui, { resourceUri: "ui://structure/v2/explore", visibility: ["app"] });
    assert.deepEqual(exploreTool._meta?.["openai/ui"]?.entrypoints, [{ type: "global" }]);
    const explore = await mcpPost(baseUrl, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "explore.open", arguments: {} },
    });
    const exploreResult = (explore.json as {
      result: { structuredContent: unknown; content: Array<{ text: string }> };
    }).result;
    const { entries } = listForkableOutputSchema.parse(exploreResult.structuredContent);
    assert.deepEqual(entries.map((entry) => [
      entry.name, entry.availability, entry.playbook_count, entry.identity_count,
      ...(entry.availability === "forkable" ? [entry.base_repo, entry.seed_tag, entry.seed_sha, entry.private_count] : []),
    ]), [
      ["Bright Smile Dental", "forkable", 28, 5, DEMO_BASE_REPO, "seed-v1", DEMO_BASE_SEED_SHA, 6],
      ...forkBases.slice(1).map((base) => [
        base.name, "forkable", base.counts.playbook_count, base.counts.identity_count,
        base.repo, "seed-v1", base.seedSha, base.counts.private_count,
      ]),
      ["Elm & Ink Studio", "preview", 0, 0],
      ["Cedarline Field Services", "preview", 0, 0],
    ]);
    assert.match(exploreResult.content[0].text, /Bright Smile Dental · 28 operating files · 5 identity files · 6 private files/);
    for (const entry of entries.filter((item) => item.availability === "preview")) {
      assert.ok(exploreResult.content[0].text.includes(`${entry.name} (preview) · ${entry.description}`));
    }
    const catalog = await mcpPost(baseUrl, {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "list_forkable", arguments: {} },
    });
    assert.equal(catalog.status, 200);
    assert.deepEqual((catalog.json as { result: unknown }).result, (explore.json as { result: unknown }).result);

    const events = await mcpPost(baseUrl, {
      jsonrpc: "2.0",
      id: 3,
      method: "events/list",
      params: {},
    });
    assert.equal(events.status, 200);
    const eventList =
      (events.json as { result?: { events?: Array<{ name: string; delivery?: string[] }> } }).result
        ?.events ?? [];
    assert.deepEqual(
      eventList.map((e) => e.name),
      ["company.push", "base.updated"],
    );
    assert.deepEqual(eventList[0].delivery, ["webhook"]);
    assert.deepEqual(eventList[1].delivery, ["webhook"]);

    const iconRes = await fetch(`${baseUrl}/icon.svg`);
    assert.equal(iconRes.status, 200);
    assert.match(iconRes.headers.get("content-type") ?? "", /image\/svg\+xml/);
  } finally {
    await cleanup();
  }
});

test("Engagement examples use bundled workspace scope and acceptance criteria over MCP", async () => {
  const { baseUrl, cleanup } = await startTestServer({ MCP_AUTH_TOKEN: "" });
  const version = "2026-07-28";
  const call = (name: string, args: Record<string, unknown> = {}) => mcpPost(baseUrl, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: {
      name,
      arguments: args,
      _meta: {
        "io.modelcontextprotocol/protocolVersion": version,
        "io.modelcontextprotocol/clientCapabilities": {},
      },
    },
  }, { "MCP-Protocol-Version": version, "Mcp-Method": "tools/call", "Mcp-Name": name });

  try {
    const kickoff = await call("draft_engagement_kickoff");
    assert.equal(kickoff.status, 200);
    const kickoffResult = (kickoff.json as {
      result: {
        content: Array<{ text: string }>;
        structuredContent: { status: string; source: object; markdown: string };
      };
    }).result;
    assert.equal(kickoffResult.structuredContent.status, "draft");
    assert.deepEqual(kickoffResult.structuredContent.source, {
      kind: "synthetic_workspace",
      workspace: "Fernport order exceptions pilot",
      paths: ["engagement/brief.md", "conventions.md", "engagement/change-control.md"],
    });
    assert.equal(kickoffResult.content[0].text, kickoffResult.structuredContent.markdown);
    assert.match(kickoffResult.content[0].text, /Out of scope\nChanging production systems/);
    assert.match(kickoffResult.content[0].text, /Working cadence\n.*twice a week/);
    assert.match(kickoffResult.content[0].text, /Escalation\nSend Mira .*Record her decision/);
    assert.match(kickoffResult.content[0].text, /Confirm at kickoff\nConfirm the approved evidence location/);

    const review = async (args?: Record<string, unknown>) => {
      const response = await call("review_engagement_deliverable", args);
      assert.equal(response.status, 200);
      return (response.json as {
        result: {
          content: Array<{ text: string }>;
          structuredContent: {
            status: string;
            revision: string;
            source: { paths: string[] };
            checks: Array<{ criterion: string; status: string; requirement: string; excerpt?: string }>;
          };
        };
      }).result;
    };

    const { content, structuredContent: firstDraft } = await review();
    assert.equal(firstDraft.revision, "first-draft");
    assert.equal(firstDraft.status, "gaps_found");
    assert.match(content[0].text, /\*\*Early signal\*\* is missing\. Define a measurable first-week indicator/);
    assert.deepEqual(firstDraft.source.paths, ["deliverables/recommendation.md", "deliverables/recommendation-draft.md"]);
    assert.deepEqual(firstDraft.checks.map(({ criterion, status }) => [criterion, status]), [
      ["Decision and owner", "present_for_review"],
      ["Options and tradeoffs", "present_for_review"],
      ["Early signal", "missing"],
      ["Evidence references", "present_for_review"],
    ]);

    const { structuredContent: revised } = await review({ revision: "revised" });
    assert.equal(revised.status, "ready_for_human_review");
    assert.equal(revised.checks.length, firstDraft.checks.length);
    assert.ok(revised.checks.every(({ status }) => status === "present_for_review"));
    const signal = revised.checks.find(({ criterion }) => criterion === "Early signal");
    assert.match(signal?.requirement ?? "", /measurable first-week indicator/);
    assert.match(signal?.excerpt ?? "", /five of six simulated exceptions/);

    for (const name of ["draft_engagement_kickoff", "review_engagement_deliverable"]) {
      const invalid = await call(name, { repo: "example/private", path: "records/notes.md" });
      const response = invalid.json as { error?: object; result?: { isError?: boolean; structuredContent?: object } };
      assert.ok(response.error || response.result?.isError);
      assert.equal(response.result?.structuredContent, undefined);
    }
  } finally {
    await cleanup();
  }
});

test("MCP Events subscribe (with verification challenge) -> GitHub push -> signed callback -> unsubscribe", async () => {
  const { baseUrl, cleanup } = await startTestServer();

  const verifications: Array<{ headers: http.IncomingHttpHeaders; rawBody: string }> = [];
  const received: Array<{ headers: http.IncomingHttpHeaders; rawBody: string }> = [];
  const firstDelivery = Promise.withResolvers<void>();
  const callbackServer = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const rawBody = Buffer.concat(chunks).toString("utf8");
    const parsed = JSON.parse(rawBody) as { type?: string; challenge?: string };
    if (parsed.type === "verification" && typeof parsed.challenge === "string") {
      verifications.push({ headers: req.headers, rawBody });
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ challenge: parsed.challenge }));
      return;
    }
    received.push({ headers: req.headers, rawBody });
    res.statusCode = 200;
    res.end("ok");
    firstDelivery.resolve();
  });
  await new Promise<void>((resolve) => callbackServer.listen(0, "127.0.0.1", resolve));
  const cbAddr = callbackServer.address();
  assert(cbAddr && typeof cbAddr === "object");
  const callbackUrl = `http://127.0.0.1:${cbAddr.port}/cb`;
  const signingSecret = `whsec_${crypto.randomBytes(32).toString("base64")}`;

  try {
    // 1. Subscribe via events/subscribe
    const subRes = await mcpPost(baseUrl, {
      jsonrpc: "2.0",
      id: 10,
      method: "events/subscribe",
      params: {
        name: "company.push",
        arguments: { repo: "runstructure/demo-co" },
        delivery: { mode: "webhook", url: callbackUrl, secret: signingSecret },
        cursor: null,
        ttlMs: 60_000,
      },
    });
    assert.equal(subRes.status, 200);
    const subResult = (
      subRes.json as {
        result?: {
          id?: string;
          refreshBefore?: string | null;
          cursor?: string | null;
          truncated?: boolean;
        };
      }
    ).result;
    const subscriptionId = subResult?.id;
    assert.ok(subscriptionId && subscriptionId.startsWith("sub_"));
    assert.equal(typeof subResult?.refreshBefore, "string");
    assert.equal(subResult?.cursor, null);
    assert.equal(subResult?.truncated, false);
    assert.equal(verifications.length, 1);

    // 1b. Idempotent re-subscribe yields the exact same deterministic ID (no duplicate)
    const subRes2 = await mcpPost(baseUrl, {
      jsonrpc: "2.0",
      id: 101,
      method: "events/subscribe",
      params: {
        name: "company.push",
        arguments: { repo: "runstructure/demo-co" },
        delivery: { mode: "webhook", url: callbackUrl, secret: signingSecret },
      },
    });
    assert.equal(
      (subRes2.json as { result?: { id?: string } }).result?.id,
      subscriptionId,
    );
    assert.equal(verifications.length, 1); // cached verification

    // 2. Reject invalid GitHub webhook signature
    const badWh = await fetch(`${baseUrl}/webhooks/github`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-GitHub-Event": "push",
        "X-Hub-Signature-256": "sha256=deadbeef",
      },
      body: JSON.stringify({}),
    });
    assert.equal(badWh.status, 401);

    // 3. Send valid signed GitHub push webhook
    const ghPayload = JSON.stringify({
      ref: "refs/heads/main",
      after: "abc1234",
      repository: { full_name: "runstructure/demo-co", default_branch: "main" },
      commits: [
        {
          message: "Update weekly routine",
          added: [],
          modified: ["routines/weekly.md"],
          removed: [],
        },
      ],
    });
    const ghSig = `sha256=${crypto.createHmac("sha256", "test-gh-secret").update(ghPayload).digest("hex")}`;
    const goodWh = await fetch(`${baseUrl}/webhooks/github`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-GitHub-Event": "push",
        "X-GitHub-Delivery": "deliv-1",
        "X-Hub-Signature-256": ghSig,
      },
      body: ghPayload,
    });
    assert.equal(goodWh.status, 202);

    // 4. Verify Standard Webhooks delivery & HMAC-SHA256 signature
    await Promise.race([
      firstDelivery.promise,
      new Promise<void>((_, reject) => {
        const timeout = setTimeout(() => reject(new Error("Callback was not delivered")), 1500);
        timeout.unref();
      }),
    ]);
    assert.equal(received.length, 1);
    const delivery = received[0];
    assert.equal(delivery.headers["x-mcp-subscription-id"], subscriptionId);
    const whId = String(delivery.headers["webhook-id"]);
    const whTs = Number(delivery.headers["webhook-timestamp"]);
    const expectedSig = signStandardWebhook(signingSecret, whId, whTs, delivery.rawBody);
    assert.equal(delivery.headers["webhook-signature"], expectedSig);

    const parsedBody = JSON.parse(delivery.rawBody) as {
      eventId: string;
      name: string;
      cursor: string | null;
      data: { repo: string; changedFiles: string[] };
    };
    assert.equal(parsedBody.eventId, whId);
    assert.equal(parsedBody.name, "company.push");
    assert.equal(parsedBody.cursor, null);
    assert.equal(parsedBody.data.repo, "runstructure/demo-co");
    assert.deepEqual(parsedBody.data.changedFiles, ["routines/weekly.md"]);

    // A protected base never emits the raw push, even for an existing subscriber.
    const baseRepo = "RunStructure/Bright-Smile-Dental";
    const baseSub = await mcpPost(baseUrl, {
      jsonrpc: "2.0",
      id: 102,
      method: "events/subscribe",
      params: {
        name: "company.push",
        arguments: { repo: baseRepo },
        delivery: { mode: "webhook", url: callbackUrl, secret: signingSecret },
      },
    });
    assert.ok((baseSub.json as { result?: { id?: string } }).result?.id);
    const basePush = JSON.stringify({
      ref: "refs/heads/main",
      after: "abcd1234",
      repository: { full_name: baseRepo, default_branch: "main" },
      commits: [{ message: "Synthetic record", added: ["records/synthetic.md"] }],
    });
    const basePushResponse = await fetch(`${baseUrl}/webhooks/github`, {
      method: "POST",
      headers: {
        "X-GitHub-Event": "push",
        "X-GitHub-Delivery": "deliv-protected",
        "X-Hub-Signature-256": `sha256=${crypto.createHmac("sha256", "test-gh-secret").update(basePush).digest("hex")}`,
      },
      body: basePush,
    });
    assert.equal(basePushResponse.status, 202);
    assert.equal(received.length, 1);

    // A re-subscribe for the same fork can replace a callback without a duplicate wake.
    for (const [id, forkRepo, url] of [
      [201, "RunStructure/Maple-Vet", callbackUrl],
      [202, "runstructure/maple-vet", `${callbackUrl}/replacement`],
      [203, "runstructure/oak-ridge-physio", callbackUrl],
    ] as const) {
      const response = await mcpPost(baseUrl, {
        jsonrpc: "2.0",
        id,
        method: "events/subscribe",
        params: {
          name: "base.updated",
          arguments: { base_repo: "runstructure/bright-smile-dental", fork_repo: forkRepo },
          delivery: { mode: "webhook", url, secret: signingSecret },
        },
      });
      assert.ok((response.json as { result?: { id?: string } }).result?.id, response.text);
    }
    const health = await (await fetch(`${baseUrl}/health`)).json() as {
      subscriptions: Array<{ event: string; fork_repo: string | null; expiresAt: string | null }>;
    };
    const forkSubscriptions = health.subscriptions.filter((sub) => sub.event === "base.updated");
    assert.deepEqual(forkSubscriptions.map((sub) => sub.fork_repo).sort(), [
      "runstructure/maple-vet",
      "runstructure/oak-ridge-physio",
    ]);
    assert.ok(forkSubscriptions.every((sub) => Object.keys(sub).length === 3 && sub.expiresAt));

    // 5. Unsubscribe using OpenAI's { name, arguments, delivery } shape
    const unsub = await mcpPost(baseUrl, {
      jsonrpc: "2.0",
      id: 11,
      method: "events/unsubscribe",
      params: {
        name: "company.push",
        arguments: { repo: "runstructure/demo-co" },
        delivery: { mode: "webhook", url: callbackUrl },
      },
    });
    assert.equal(unsub.status, 200);
    assert.deepEqual((unsub.json as { result?: unknown }).result, {});
  } finally {
    await new Promise<void>((resolve) => callbackServer.close(() => resolve()));
    await cleanup();
  }
});

test("fork completes native MRTR and handles cancellation without side effects", async () => {
  const { app, baseUrl, cleanup } = await startTestServer();
  const version = "2026-07-28";
  const baseRepo = "runstructure/bright-smile-dental";
  const nativeForm = {
    "io.modelcontextprotocol/protocolVersion": version,
    "io.modelcontextprotocol/clientCapabilities": {
      elicitation: { form: {} },
      extensions: { "openai/elicitation": { form: {} } },
    },
  };
  const callFork = (id: number, params: Record<string, unknown> = {}) => mcpPost(baseUrl, {
    jsonrpc: "2.0",
    id,
    method: "tools/call",
    params: { name: "fork", arguments: { base_repo: baseRepo }, _meta: nativeForm, ...params },
  }, { "MCP-Protocol-Version": version, "Mcp-Method": "tools/call", "Mcp-Name": "fork" });

  try {
    const initial = await callFork(1);
    const first = (initial.json as {
      result: {
        resultType: string;
        inputRequests: Record<string, {
          method: string;
          params: { requestedSchema: object; _meta: Record<string, { requestedSchema: {
            properties: Record<string, { default: string }>;
            required: string[];
          } }> };
        }>;
      };
    }).result;
    assert.equal(first?.resultType, "input_required", initial.text);
    assert.deepEqual(Object.keys(first.inputRequests), ["fork_answers"]);
    const request = first.inputRequests.fork_answers;
    assert.equal(request.method, "elicitation/create");
    const extensionSchema = request.params._meta["openai/elicitation"].requestedSchema;
    assert.deepEqual(request.params.requestedSchema, extensionSchema);
    const { properties, required } = extensionSchema;
    assert.deepEqual(required, ["client_name", "owner_and_voice", "about"]);
    assert.equal(properties.client_name.default, "Maple Vet Clinic");
    assert.equal(properties.owner_and_voice.default, "Dr. Priya Raman · Warm, brief, no jargon");
    assert.equal(properties.about.default, "A two-vet clinic for dogs and cats in Portland.");

    const accepted = await callFork(2, {
      inputResponses: { fork_answers: {
        action: "accept",
        content: {
          client_name: "Test Vet",
          owner_and_voice: properties.owner_and_voice.default,
          about: properties.about.default,
        },
      } },
    });
    const preview = (accepted.json as {
      result: { content: Array<{ text: string }>; structuredContent: {
        status: string; client_name: string; message: string;
      } };
    }).result;
    assert.equal(preview?.structuredContent?.status, "preview", accepted.text);
    assert.equal(preview.structuredContent.client_name, "Test Vet");
    assert.equal(preview.content[0].text, preview.structuredContent.message);

    const coreOnly = {
      "io.modelcontextprotocol/protocolVersion": version,
      "io.modelcontextprotocol/clientCapabilities": { elicitation: { form: {} } },
    };
    const acceptedCore = await callFork(7, {
      _meta: coreOnly,
      inputResponses: { fork_answers: { action: "accept", content: {
        client_name: "Core Vet",
        owner_and_voice: properties.owner_and_voice.default,
        about: properties.about.default,
      } } },
    });
    assert.equal((acceptedCore.json as {
      result: { structuredContent: { client_name: string } };
    }).result?.structuredContent?.client_name, "Core Vet", acceptedCore.text);

    for (const [id, action] of [[3, "cancel"], [4, "decline"]] as const) {
      const cancelled = await callFork(id, {
        ...(action === "decline" ? { _meta: coreOnly } : {}),
        inputResponses: { fork_answers: { action } },
      });
      assert.deepEqual((cancelled.json as {
        result: { structuredContent: object };
      }).result?.structuredContent, { status: "cancelled", message: "Fork cancelled." });
    }

    const empty = await callFork(8, {
      inputResponses: { fork_answers: { action: "accept", content: {} } },
    });
    assert.equal((empty.json as {
      result: { structuredContent: { status: string } };
    }).result?.structuredContent?.status, "unavailable", empty.text);
    assert.deepEqual(await app.events.store.listByEvent("base.updated"), []);

    const unsupported = await callFork(5, {
      _meta: { "io.modelcontextprotocol/protocolVersion": version,
        "io.modelcontextprotocol/clientCapabilities": {} },
    });
    assert.equal((unsupported.json as {
      result: { structuredContent: { client_name: string } };
    }).result?.structuredContent?.client_name, "Maple Vet Clinic", unsupported.text);

    const legacyCheck = await mcpPost(baseUrl, {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "check", arguments: { repo: baseRepo } },
    });
    assert.equal((legacyCheck.json as { result?: { isError: boolean } }).result?.isError, true);
    assert.match(legacyCheck.text, /disabled for fork bases/);
  } finally {
    await cleanup();
  }
});

function mockForkOperations(overrides: Partial<ForkOperations>): ForkOperations {
  const unexpected = async () => { throw new Error("Unexpected fork operation"); };
  return {
    createFork: unexpected,
    getUpdate: unexpected,
    applyUpdate: unexpected,
    getBaseChanges: unexpected,
    getForkProvenance: unexpected,
    ...overrides,
  };
}

test("the app confirmation is private to the UI and creates one fork on explicit submit", async () => {
  let writes = 0;
  const forkOperations = mockForkOperations({
    async createFork(_config, repo, answers, seed) {
      writes++;
      assert.equal(seed, DEMO_BASE_SEED_SHA);
      assert.equal(repo, DEMO_BASE_REPO);
      assert.deepEqual(answers, forkAnswerDefaults);
      return {
        reused: writes > 1,
        receipt: {
          base_repo: repo,
          base_name: "Bright Smile Dental",
          base_sha: DEMO_BASE_SEED_SHA,
          fork_repo: "runstructure/maple-vet",
          fork_url: "https://github.com/runstructure/maple-vet",
          fork_commit_sha: "b".repeat(40),
          client_name: answers.client_name,
          playbook_count: 28,
          identity_count: 5,
          skipped_private_count: 6,
          still_mentions_original: [],
          check_errors: 0,
          pack_ids: [],
        },
      };
    },
  });
  const { baseUrl, cleanup } = await startTestServer({ GITHUB_TOKEN: "test" }, { forkOperations });
  const version = "2026-07-28";
  const callFork = (id: number, parameters: Record<string, unknown> = {}, metadata: Record<string, unknown> = {}) =>
    mcpPost(baseUrl, {
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: {
        name: "fork",
        arguments: { base_repo: DEMO_BASE_REPO },
        ...parameters,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": version,
          "io.modelcontextprotocol/clientCapabilities": {
            elicitation: { form: {} },
            extensions: { "openai/elicitation": { form: {} } },
          },
          ...metadata,
        },
      },
    }, { "MCP-Protocol-Version": version, "Mcp-Method": "tools/call", "Mcp-Name": "fork" });
  type PreviewResult = {
    result: {
      structuredContent: Record<string, unknown>;
      _meta: {
        forkConfirmation: { token: string; url: string };
        reviewClientDetails?: boolean;
        forkFormAnswers?: typeof forkAnswerDefaults;
      };
      content: Array<{ text: string }>;
    };
  };
  try {
    const cancellation = await callFork(1, { inputResponses: { fork_answers: { action: "cancel" } } });
    const fallback = (cancellation.json as PreviewResult).result;
    assert.equal(fallback.structuredContent.status, "preview");
    assert.match(fallback.content[0].text, /prefilled client details are ready/);
    assert.ok(fallback._meta.forkConfirmation.token);

    const declined = await callFork(2, { inputResponses: { fork_answers: { action: "decline" } } });
    const declineResult = (declined.json as PreviewResult).result;
    assert.equal(declineResult.structuredContent.status, "preview");
    assert.equal(declineResult._meta?.reviewClientDetails, true);
    assert.match(declineResult.content[0].text, /Review client details/);
    const declinedGrant = declineResult._meta.forkConfirmation;
    assert.ok(declinedGrant.token);
    assert.doesNotMatch(JSON.stringify([declineResult.structuredContent, declineResult.content]), new RegExp(declinedGrant.token));
    assert.equal(writes, 0);

    const inCard = await callFork(3, {}, { [FORK_FORM_PRESENTATION]: "in-card" });
    const { result } = inCard.json as PreviewResult;
    assert.equal(result.structuredContent.status, "preview");
    const { token, url } = result._meta.forkConfirmation;
    assert.equal(new URL(url).pathname, "/fork/confirm");
    assert.doesNotMatch(JSON.stringify([result.structuredContent, result.content]), new RegExp(token));
    assert.equal(writes, 0);

    const nativeAnswers = { ...forkAnswerDefaults, owner_and_voice: "Native form test answer" };
    const accepted = await callFork(4, { inputResponses: { fork_answers: { action: "accept", content: nativeAnswers } } });
    const nativePreview = (accepted.json as PreviewResult).result;
    assert.equal(nativePreview.structuredContent.status, "preview");
    assert.deepEqual(nativePreview._meta.forkFormAnswers, nativeAnswers);
    assert.doesNotMatch(JSON.stringify([nativePreview.structuredContent, nativePreview.content]), /Native form test answer/);
    assert.equal(writes, 0);

    const submit = (body: object) => fetch(`${baseUrl}/fork/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "null" },
      body: JSON.stringify(body),
    });
    const confirm = (key: string, answers = forkAnswerDefaults) => submit({ intent: "create-fork", token: key, answers });
    assert.equal((await submit({ token, answers: forkAnswerDefaults })).status, 400);
    assert.equal((await confirm("a".repeat(43))).status, 409);
    assert.equal(writes, 0);

    const responses = await Promise.all([confirm(token), confirm(token)]);
    const results = await Promise.all(responses.map(async (response) => {
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      return response.json() as Promise<{ status: string; message: string }>;
    }));
    assert.equal(results[0].status, "forked");
    assert.match(results[0].message, /^Created runstructure\/maple-vet/);
    assert.deepEqual(results[0], results[1]);
    assert.equal((await confirm(token, { ...forkAnswerDefaults, client_name: "Different client" })).status, 409);
    assert.equal(writes, 1);
    const reused = await confirm(declinedGrant.token);
    assert.equal(reused.status, 200);
    assert.match((await reused.json() as { message: string }).message, /^Existing company repository · runstructure\/maple-vet/);
  } finally {
    await cleanup();
  }
});

test("install_pack shares the fork panel and returns the updated typed receipt", async () => {
  const forkRepo = "runstructure/maple-vet";
  const forkOperations = mockForkOperations({
    async installPack(_config, input) {
      assert.deepEqual(input, { fork_repo: forkRepo, pack_id: "gtm-outbound" });
      return {
        status: "installed",
        message: "Installed GTM Pack.",
        installed_files: [
          "departments/marketing/mission.md", "departments/marketing/processes/research.md",
          "departments/marketing/processes/outreach.md", "departments/marketing/processes/review.md",
        ],
        receipt: {
          base_repo: DEMO_BASE_REPO,
          base_name: "Bright Smile Dental",
          base_sha: "a".repeat(40),
          fork_repo: forkRepo,
          fork_url: `https://github.com/${forkRepo}`,
          fork_commit_sha: "b".repeat(40),
          client_name: "Maple Vet Clinic",
          playbook_count: 32,
          identity_count: 5,
          skipped_private_count: 6,
          check_errors: 0,
          still_mentions_original: [],
          pack_ids: ["gtm-outbound"],
        },
      };
    },
  });
  const { baseUrl, cleanup } = await startTestServer({}, { forkOperations });
  try {
    const listed = await mcpPost(baseUrl, { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    const tool = (listed.json as {
      result: { tools: Array<{ name: string; _meta?: { ui: { resourceUri: string } } }> };
    }).result.tools.find((entry) => entry.name === "install_pack");
    assert.equal(tool?._meta?.ui.resourceUri, "ui://structure/fork-panel");
    const result = await mcpPost(baseUrl, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "install_pack", arguments: { fork_repo: forkRepo, pack_id: "gtm-outbound" } },
    });
    const receipt = (result.json as {
      result: { structuredContent: { installed_files: string[]; receipt: { playbook_count: number } } };
    }).result.structuredContent;
    assert.equal(receipt.installed_files.length, 4);
    assert.equal(receipt.receipt.playbook_count, 32);
  } finally {
    await cleanup();
  }
});

test("GitHub acknowledges before Compare and wakes each fork once with filtered data", async () => {
  const baseSha = "b".repeat(40);
  const privateSha = "c".repeat(40);
  const beforeSha = "a".repeat(40);
  const allowCompare = Promise.withResolvers<void>();
  const compareStarted = Promise.withResolvers<void>();
  const bothDelivered = Promise.withResolvers<void>();
  const comparisons: string[] = [];
  const deliveries: Array<{ headers: http.IncomingHttpHeaders; body: string }> = [];
  const signingSecret = `whsec_${crypto.randomBytes(32).toString("base64")}`;
  const forkOperations = mockForkOperations({
    async getBaseChanges(_config, repo, before, after) {
      assert.equal(repo, DEMO_BASE_REPO);
      assert.equal(before, beforeSha);
      comparisons.push(after);
      compareStarted.resolve();
      await allowCompare.promise;
      return {
        base_files_pushed: after === privateSha ? 1 : 2,
        skipped_private_count: 1,
        compare_url: `https://github.com/${repo}/compare/${before}...${after}`,
        commit_url: `https://github.com/${repo}/commit/${after}`,
        changed_runs_files: after === privateSha ? [] : ["routines/weekly-client-update.md"],
      };
    },
  });
  const { app, baseUrl, cleanup } = await startTestServer({}, { forkOperations });
  const callback = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    deliveries.push({ headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
    res.end("ok");
    if (deliveries.length === 2) bothDelivered.resolve();
  });
  await new Promise<void>((resolve) => callback.listen(0, "127.0.0.1", resolve));
  const addr = callback.address();
  assert(addr && typeof addr === "object");
  const callbackUrl = `http://127.0.0.1:${addr.port}/events`;
  const forks = ["runstructure/maple-vet", "runstructure/oak-ridge-physio"];
  const sendPush = (deliveryId: string, after: string, forced = false) => {
    const body = JSON.stringify({
      before: beforeSha,
      after,
      forced,
      ref: "refs/heads/main",
      repository: { full_name: DEMO_BASE_REPO, default_branch: "main" },
      commits: [{ message: "Synthetic sensitive message", added: ["records/synthetic.md"] }],
    });
    return fetch(`${baseUrl}/webhooks/github`, {
      method: "POST",
      headers: {
        "X-GitHub-Event": "push",
        "X-GitHub-Delivery": deliveryId,
        "X-Hub-Signature-256": `sha256=${crypto.createHmac("sha256", "test-gh-secret").update(body).digest("hex")}`,
      },
      body,
      signal: AbortSignal.timeout(1500),
    });
  };
  try {
    await Promise.all(forks.map((repo, index) => app.events.store.add({
      id: `test-${index}`,
      eventName: "base.updated",
      arguments: { base_repo: DEMO_BASE_REPO, fork_repo: repo },
      callbackUrl,
      secret: signingSecret,
      createdAt: new Date().toISOString(),
      expiresAt: null,
    })));

    assert.equal((await sendPush("original", baseSha)).status, 202);
    await compareStarted.promise;
    assert.equal(deliveries.length, 0);
    assert.equal((await sendPush("original", "d".repeat(40))).status, 202);
    assert.equal((await sendPush("redelivery", baseSha)).status, 202);
    assert.equal((await sendPush("reset", "e".repeat(40), true)).status, 202);
    allowCompare.resolve();
    await Promise.race([
      bothDelivered.promise,
      new Promise<void>((_, reject) => {
        const timeout = setTimeout(() => reject(new Error("Fork callbacks not delivered")), 1500);
        timeout.unref();
      }),
    ]);
    assert.equal((await sendPush("private", privateSha)).status, 202);
  } finally {
    allowCompare.resolve();
    await cleanup();
    await new Promise<void>((resolve) => callback.close(() => resolve()));
  }
  assert.deepEqual(comparisons, [baseSha, privateSha]);
  assert.equal(deliveries.length, 2);
  assert.deepEqual(deliveries.map(({ body }) => JSON.parse(body).data.fork_repo).sort(), forks);
  for (const { body, headers } of deliveries) {
    const payload = JSON.parse(body);
    const { data } = payload;
    assert.equal(payload.name, "base.updated");
    assert.equal(data.base_files_pushed, 2);
    assert.equal(data.skipped_private_count, 1);
    assert.equal(data.forks_notified_count, 2);
    assert.deepEqual(data.other_forks_notified, forks.filter((repo) => repo !== data.fork_repo));
    assert.deepEqual(data.changed_runs_files, ["routines/weekly-client-update.md"]);
    assert.equal(data.commit_url, `https://github.com/${DEMO_BASE_REPO}/commit/${baseSha}`);
    assert.doesNotMatch(body, /Synthetic sensitive message|records\/synthetic\.md|commit_messages/);
    assert.equal(headers["webhook-signature"], signStandardWebhook(
      signingSecret, String(headers["webhook-id"]), Number(headers["webhook-timestamp"]), body,
    ));
  }
});

test("MCP 2026-07-28 server/discover advertises events and tools capabilities", async () => {
  const { baseUrl, cleanup } = await startTestServer();
  try {
    const res = await mcpPost(
      baseUrl,
      {
        jsonrpc: "2.0",
        id: 1,
        method: "server/discover",
        params: {
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      },
      {
        "MCP-Protocol-Version": "2026-07-28",
        "Mcp-Method": "server/discover",
      },
    );
    assert.equal(res.status, 200);
    const result = (
      res.json as { result?: { supportedVersions?: string[]; capabilities?: Record<string, unknown> } }
    ).result;
    assert.ok(result?.supportedVersions?.includes("2026-07-28"));
    assert.ok(result?.capabilities?.events);
    assert.ok(result?.capabilities?.tools);
  } finally {
    await cleanup();
  }
});

test("Bearer auth blocks /mcp when MCP_AUTH_TOKEN is configured", async () => {
  const { baseUrl, cleanup } = await startTestServer({ MCP_AUTH_TOKEN: "secret-token-123" });
  try {
    const unauth = await mcpPost(baseUrl, { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    assert.equal(unauth.status, 401);

    const authed = await mcpPost(
      baseUrl,
      { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
      { Authorization: "Bearer secret-token-123" },
    );
    assert.equal(authed.status, 200);
  } finally {
    await cleanup();
  }
});
