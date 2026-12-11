import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { forkBases } from "../dist/fork/bases.js";

const origin = new URL(process.argv[2] ?? "https://mcp.runstructure.com");
const version = "2026-07-28";
const apps = [
  ["explore.open", "ui://structure/v4/explore", "explore.html"],
  ["list_forkable", "ui://structure/v4/explore/catalog", "explore.html"],
  ["genesis.open", "ui://structure/v4/explore/start", "explore.html"],
  ["fork", "ui://structure/fork-panel", "fork-panel.html"],
  ["install_pack", "ui://structure/fork-panel", "fork-panel.html"],
  ["get_update", "ui://structure/update-card", "update-card.html"],
  ["apply_update", "ui://structure/update-card", "update-card.html"],
];

async function callMcp(method, params = {}) {
  const response = await fetch(new URL("/mcp", origin), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": version,
      "Mcp-Method": method,
      ...((params.uri || params.name) && { "Mcp-Name": params.uri ?? params.name }),
    },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method, params: {
        ...params,
        _meta: { "io.modelcontextprotocol/protocolVersion": version, "io.modelcontextprotocol/clientCapabilities": {} },
      },
    }),
    signal: AbortSignal.timeout(12_000),
  });
  assert.equal(response.status, 200, `${method} ${params.uri ?? ""}`);
  const raw = await response.text();
  const data = raw.trim().startsWith("{") ? raw : raw.split("\n").find((line) => line.startsWith("data: "))?.slice(6);
  assert.ok(data, `${method} did not return JSON-RPC`);
  const { result } = JSON.parse(data);
  assert.ok(result, `${method} did not return a result`);
  return result;
}

const [health, registry, discovery, eventRegistry, gallery] = await Promise.all([
  fetch(new URL("/health", origin), { signal: AbortSignal.timeout(12_000) }).then((response) => response.json()),
  callMcp("tools/list"),
  callMcp("server/discover"),
  callMcp("events/list"),
  callMcp("tools/call", { name: "explore.open", arguments: {} }),
]);
assert.equal(health.ok, true, "The hosted MCP failed its health check");
assert.ok(discovery.capabilities?.events, "The hosted MCP did not advertise events");
const baseUpdates = eventRegistry.events.find(({ name }) => name === "base.updated");
assert.deepEqual(baseUpdates?.delivery, ["webhook"], "The hosted MCP did not advertise base.updated webhooks");
assert.deepEqual([...baseUpdates.inputSchema.required].sort(), ["base_repo", "fork_repo"]);
for (const [name, uri] of apps) {
  const tool = registry.tools.find((entry) => entry.name === name);
  assert.equal(tool?._meta?.ui?.resourceUri, uri, `${name} advertises a different resource`);
  assert.ok(tool.outputSchema, `${name} is missing its output schema`);
}
const launcher = registry.tools.find(({ name }) => name === "explore.open");
assert.deepEqual(launcher._meta.ui.visibility, ["app"]);
assert.deepEqual(launcher._meta["openai/ui"].entrypoints, [{ type: "global" }]);
const entries = gallery.structuredContent?.entries;
assert.ok(Array.isArray(entries), "Company Explore did not return a catalog");
for (const base of forkBases) {
  const entry = entries.find(({ base_repo }) => base_repo === base.repo);
  assert.equal(entry?.availability, "forkable", `${base.name} is missing from the forkable catalog`);
  assert.equal(entry.seed_sha, base.seedSha, base.name);
  assert.equal(entry.private_count, base.counts.private_count, base.name);
}

const resources = new Map(apps.map(([, uri, file]) => [uri, file]));
await Promise.all([...resources].map(async ([uri, file]) => {
  const [remote, local] = await Promise.all([
    callMcp("resources/read", { uri }),
    readFile(new URL(`../dist/ui/${file}`, import.meta.url), "utf8"),
  ]);
  assert.ok(remote.contents[0]?.text === local, `${uri} differs from the locally tested build`);
  if (uri === "ui://structure/v4/explore/start") {
    assert.equal(remote.contents[0]._meta["openai/ui"].preferredDisplayMode, "inline");
  }
}));
const consulting = await callMcp("tools/call", {
  name: "genesis.open",
  arguments: { kind: "project", template_repo: "runstructure/consulting-engagement" },
});
assert.deepEqual(consulting.structuredContent?.entries.map(({ name }) => name), ["Consulting Engagement"]);
console.log(`Live Work preflight passed for ${origin.origin}. The global Company Explore returned ${entries.length} catalog entries. All ${apps.length} tool bindings, ${resources.size} resources, and the base.updated event match. Active subscriptions: ${health.activeSubscriptions}.`);
