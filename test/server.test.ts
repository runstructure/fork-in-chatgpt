import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { loadConfig } from "../src/config.ts";
import { signStandardWebhook } from "../src/events/webhook.ts";
import { createHostedMcpApp } from "../src/server.ts";

async function startTestServer(overrides: Record<string, string> = {}) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "structure-mcp-test-"));
  const config = loadConfig({
    ...process.env,
    PORT: "0",
    HOST: "127.0.0.1",
    DATA_DIR: dataDir,
    ALLOW_PRIVATE_CALLBACKS: "1",
    GITHUB_WEBHOOK_SECRET: "test-gh-secret",
    ...overrides,
  });
  const app = createHostedMcpApp(config);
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
    assert.deepEqual(body.events, ["company.push"]);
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
    const toolNames = (
      (tools.json as { result?: { tools?: Array<{ name: string }> } }).result?.tools ?? []
    )
      .map((t) => t.name)
      .sort();
    assert.deepEqual(toolNames, ["check", "propose", "status"]);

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
      ["company.push"],
    );
    assert.deepEqual(eventList[0].delivery, ["webhook"]);

    const iconRes = await fetch(`${baseUrl}/icon.svg`);
    assert.equal(iconRes.status, 200);
    assert.match(iconRes.headers.get("content-type") ?? "", /image\/svg\+xml/);
  } finally {
    await cleanup();
  }
});

test("MCP Events subscribe (with verification challenge) -> GitHub push -> signed callback -> unsubscribe", async () => {
  const { baseUrl, cleanup } = await startTestServer();

  const verifications: Array<{ headers: http.IncomingHttpHeaders; rawBody: string }> = [];
  const received: Array<{ headers: http.IncomingHttpHeaders; rawBody: string }> = [];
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
