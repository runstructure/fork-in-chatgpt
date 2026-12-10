import crypto from "node:crypto";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { loadConfig, type ServerConfig } from "./config.ts";
import { DEMO_REHEARSAL_FORK } from "./demo/fixtures.ts";
import { handleDemoTrigger } from "./demo/trigger.ts";
import { deliverBaseUpdates } from "./events/base_updates.ts";
import { EventRegistry } from "./events/registry.ts";
import { engagementExamples } from "./extensions/engagement_examples.ts";
import { createForkPlugin, registerForkEvents } from "./extensions/fork_plugin.ts";
import { isForkBaseRepo } from "./fork/bases.ts";
import { createFork } from "./fork/fork.ts";
import { getBaseChanges } from "./fork/github_compare.ts";
import { installPack } from "./fork/pack.ts";
import { applyUpdate, getForkProvenance, getUpdate } from "./fork/update.ts";
import {
  FORK_CONFIRMATION_PATH,
  ForkRuntime,
  forkConfirmationInput,
  type ForkOperations,
} from "./fork_runtime.ts";
import { verifyGitHubWebhookSignature } from "./github.ts";
import {
  createStructureMcpServer,
  registerCoreEvents,
  type McpServerExtension,
} from "./mcp/server.ts";
import { getStructureVersion } from "./structure_cli.ts";

export interface GitHubWebhookEvent {
  deliveryId: string;
  event: string;
  payload: Record<string, unknown>;
}

export type GitHubWebhookListener = (evt: GitHubWebhookEvent) => Promise<void> | void;

type DemoTrigger = (config: ServerConfig, body: unknown) => Promise<{
  commit_sha: string;
  commit_url: string;
  status: "pushed" | "already_pushed";
}>;

export interface HostedMcpApp {
  server: http.Server;
  config: ServerConfig;
  events: EventRegistry;
  addGitHubWebhookListener: (listener: GitHubWebhookListener) => void;
  close: () => Promise<void>;
}

function setCorsHeaders(res: ServerResponse): void {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, Accept, MCP-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name",
  );
  res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id, MCP-Protocol-Version");
}

const ICON_SVG_ADAPTIVE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><style>.li,.lr{fill:none;stroke:#0d1a30;stroke-linecap:butt}.lr{stroke:#e02a3d}@media (prefers-color-scheme:dark){.li{stroke:#f4f8ff}}</style><line class="lr" x1="4" y1="22" x2="22" y2="4" stroke-width="3.4"/><line class="li" x1="11" y1="27" x2="28" y2="10" stroke-width="3.4"/></svg>';
const ICON_SVG_LIGHT =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><line stroke="#e02a3d" stroke-linecap="butt" x1="4" y1="22" x2="22" y2="4" stroke-width="3.4"/><line stroke="#0d1a30" stroke-linecap="butt" x1="11" y1="27" x2="28" y2="10" stroke-width="3.4"/></svg>';
const ICON_SVG_DARK =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><line stroke="#e02a3d" stroke-linecap="butt" x1="4" y1="22" x2="22" y2="4" stroke-width="3.4"/><line stroke="#f4f8ff" stroke-linecap="butt" x1="11" y1="27" x2="28" y2="10" stroke-width="3.4"/></svg>';

function sendSvg(res: ServerResponse, svg: string): void {
  res.statusCode = 200;
  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.setHeader("Content-Length", Buffer.byteLength(svg));
  res.end(svg);
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body, null, 2);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Length", Buffer.byteLength(text));
  res.end(text);
}

async function readRawBody(req: IncomingMessage, maxBytes = 4 * 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : (chunk as Buffer);
    total += buf.length;
    if (total > maxBytes) {
      throw Object.assign(new Error("Request body too large"), { status: 413 });
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

function checkBearerAuth(req: IncomingMessage, expectedToken: string | null): boolean {
  if (!expectedToken) return true;
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith("Bearer ")) return false;
  const actual = Buffer.from(auth.slice("Bearer ".length).trim(), "utf8");
  const expected = Buffer.from(expectedToken, "utf8");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

const PUSH_DEDUPE_TTL = 24 * 60 * 60_000;
const PUSH_DEDUPE_LIMIT = 4096;

export function createHostedMcpApp(
  config: ServerConfig,
  options: {
    extensions?: McpServerExtension[];
    forkOperations?: ForkOperations;
    demoTrigger?: DemoTrigger;
  } = {},
): HostedMcpApp {
  const events = new EventRegistry(config.dataDir, {
    allowPrivateCallbacks: config.allowPrivateCallbacks,
  });
  const runtime = options.forkOperations && new ForkRuntime(config, options.forkOperations);
  registerCoreEvents(events);
  registerForkEvents(events, runtime);

  const githubListeners: GitHubWebhookListener[] = [];
  const deliveryHistory = new Map<string, number>();
  const pendingDeliveries = new Set<Promise<void>>();

  function isDuplicatePush(deliveryId: string, payload: Record<string, unknown>): boolean {
    const now = Date.now();
    for (const [key, expiry] of deliveryHistory) {
      if (expiry > now) break;
      deliveryHistory.delete(key);
    }
    const keys: string[] = [];
    if (deliveryId !== "unknown") keys.push(`delivery:${deliveryId}`);
    const repo = payload.repository as { full_name?: string } | undefined;
    if (typeof repo?.full_name === "string" && typeof payload.after === "string" &&
        typeof payload.ref === "string") {
      keys.push(`commit:${repo.full_name.toLowerCase()}:${payload.ref}:${payload.after}`);
    }
    if (keys.some((key) => deliveryHistory.has(key))) return true;
    for (const key of keys) deliveryHistory.set(key, now + PUSH_DEDUPE_TTL);
    while (deliveryHistory.size > PUSH_DEDUPE_LIMIT) {
      const oldest = deliveryHistory.keys().next().value;
      if (!oldest) break;
      deliveryHistory.delete(oldest);
    }
    return false;
  }

  function queueWebhookDelivery(event: GitHubWebhookEvent): void {
    const task = new Promise<void>((resolve) => setImmediate(resolve)).then(async () => {
      const deliveries = await Promise.allSettled(githubListeners.map(async (listen) => listen(event)));
      const failed = deliveries.filter((delivery) => delivery.status === "rejected").length;
      if (failed) console.error(`[webhooks] ${failed} GitHub webhook listeners failed`);
    });
    pendingDeliveries.add(task);
    void task.then(() => pendingDeliveries.delete(task));
  }

  if (runtime) githubListeners.push(deliverBaseUpdates(events, runtime));

  // Default core listener: emit general-purpose `company.push` MCP events on GitHub pushes.
  githubListeners.push(async ({ event, payload }) => {
    if (event !== "push") return;
    const repoObj = payload.repository as { full_name?: string; default_branch?: string } | undefined;
    const repo = repoObj?.full_name;
    const ref = typeof payload.ref === "string" ? payload.ref : "";
    const defaultBranch = repoObj?.default_branch ?? "main";
    if (!repo || isForkBaseRepo(repo) || ref !== `refs/heads/${defaultBranch}`) return;

    const rawCommits = Array.isArray(payload.commits)
      ? (payload.commits as Array<{
          message?: string;
          added?: string[];
          modified?: string[];
          removed?: string[];
        }>)
      : [];
    const changedSet = new Set<string>();
    for (const c of rawCommits) {
      for (const f of [...(c.added ?? []), ...(c.modified ?? []), ...(c.removed ?? [])]) {
        changedSet.add(f);
      }
    }

    const deliveries = await events.emit("company.push", {
      repo,
      ref,
      commit: typeof payload.after === "string" ? payload.after : "",
      commits: rawCommits.map((c) => (c.message ?? "").split("\n")[0]).filter(Boolean),
      changedFiles: [...changedSet].sort(),
    });

    if (deliveries.length > 0) {
      console.log(
        `[mcp-events] company.push ${repo}: delivered ${deliveries.filter((d) => d.ok).length}/${deliveries.length}`,
      );
    }
  });

  const mcpHandler = createMcpHandler(
    () =>
      createStructureMcpServer({
        config,
        events,
        extensions: [createForkPlugin(runtime), engagementExamples, ...(options.extensions ?? [])],
      }),
    {
      onerror: (err) => {
        console.error("[mcp] handler error:", err.message);
      },
    },
  );

  const nodeMcpHandler = toNodeHandler(mcpHandler, {
    onerror: (err) => {
      console.error("[mcp] node adapter error:", err.message);
    },
  });

  let cachedStructureVersion: string | null | undefined = undefined;

  const server = http.createServer(async (req, res) => {
    setCorsHeaders(res);

    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const pathname = url.pathname;

    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.end();
      return;
    }

    if ((pathname === "/" || pathname === "/health") && req.method === "GET") {
      if (cachedStructureVersion === undefined) {
        cachedStructureVersion = await getStructureVersion(config.structureBin);
      }
      await events.store.load();
      const subscriptions = events.store.listAll().map((sub) => ({
        event: sub.eventName,
        fork_repo: sub.eventName === "base.updated" ? sub.arguments.fork_repo : null,
        expiresAt: sub.expiresAt,
      }));
      sendJson(res, 200, {
        ok: true,
        service: "structure-hosted-mcp",
        version: "0.1.0",
        mcpEndpoint: "/mcp",
        webhookEndpoint: "/webhooks/github",
        structureCli: cachedStructureVersion ?? "unavailable",
        githubConfigured: Boolean(config.githubToken),
        webhookSecretConfigured: Boolean(config.githubWebhookSecret),
        authRequired: Boolean(config.mcpAuthToken),
        events: events.listDefinitions().map((d) => d.name),
        activeSubscriptions: subscriptions.length,
        subscriptions,
      });
      return;
    }

    if (pathname === "/icon.svg" && req.method === "GET") {
      sendSvg(res, ICON_SVG_ADAPTIVE);
      return;
    }
    if (pathname === "/icon-light.svg" && req.method === "GET") {
      sendSvg(res, ICON_SVG_LIGHT);
      return;
    }
    if (pathname === "/icon-dark.svg" && req.method === "GET") {
      sendSvg(res, ICON_SVG_DARK);
      return;
    }

    if (pathname === "/mcp") {
      if (!checkBearerAuth(req, config.mcpAuthToken)) {
        res.setHeader("WWW-Authenticate", 'Bearer realm="structure-hosted-mcp"');
        sendJson(res, 401, { error: "Unauthorized" });
        return;
      }
      const mcpMethod = req.headers["mcp-method"];
      const mcpProto = req.headers["mcp-protocol-version"];
      console.log(
        `[mcp] ${req.method} /mcp method=${Array.isArray(mcpMethod) ? mcpMethod[0] : (mcpMethod ?? "-")} proto=${Array.isArray(mcpProto) ? mcpProto[0] : (mcpProto ?? "-")}`,
      );
      await nodeMcpHandler(req, res);
      return;
    }

    if (pathname === FORK_CONFIRMATION_PATH && req.method === "POST" && runtime) {
      res.setHeader("Cache-Control", "no-store");
      try {
        const body: unknown = JSON.parse((await readRawBody(req, 8192)).toString("utf8"));
        const parsed = forkConfirmationInput.safeParse(body);
        if (!parsed.success) {
          sendJson(res, 400, { status: "unavailable", message: "Reopen the fork card, review the client details, and select Create fork." });
          return;
        }
        const pending = runtime.confirm(parsed.data.token, parsed.data.answers);
        if (!pending) {
          sendJson(res, 409, { status: "unavailable", message: "Open Fork again for a fresh form." });
          return;
        }
        const result = await pending;
        sendJson(res, result.status === "forked" ? 200 : 422, result);
      } catch {
        sendJson(res, 400, { status: "unavailable", message: "The fork form could not be read." });
      }
      return;
    }

    if (req.method === "POST" && config.demoTriggerToken &&
        (pathname === "/demo/trigger" || pathname === "/demo/purge-subscription")) {
      if (!checkBearerAuth(req, config.demoTriggerToken)) {
        sendJson(res, 401, { error: "Unauthorized" });
        return;
      }
      try {
        const raw = (await readRawBody(req, 4096)).toString("utf8");
        const body: unknown = raw ? JSON.parse(raw) : {};
        if (pathname === "/demo/trigger" && options.demoTrigger) {
          sendJson(res, 200, await options.demoTrigger(config, body));
        } else if (pathname === "/demo/purge-subscription" &&
            body && typeof body === "object" && "fork_repo" in body &&
            body.fork_repo === DEMO_REHEARSAL_FORK) {
          sendJson(res, 200, { removed: await events.store.removeFork(body.fork_repo) });
        } else {
          sendJson(res, 400, { error: "Unknown demo action or fork" });
        }
      } catch {
        sendJson(res, 422, { error: "The demo action failed. Check the configured demo repository and token." });
      }
      return;
    }

    if (pathname === "/webhooks/github" && req.method === "POST") {
      try {
        const rawBody = await readRawBody(req);
        if (!config.githubWebhookSecret) {
          sendJson(res, 503, { error: "GITHUB_WEBHOOK_SECRET is not configured" });
          return;
        }
        const sig = req.headers["x-hub-signature-256"];
        const sigStr = Array.isArray(sig) ? sig[0] : sig;
        if (!verifyGitHubWebhookSignature(config.githubWebhookSecret, rawBody, sigStr)) {
          sendJson(res, 401, { error: "Invalid GitHub webhook signature" });
          return;
        }

        const eventHeader = req.headers["x-github-event"];
        const deliveryHeader = req.headers["x-github-delivery"];
        const event = (Array.isArray(eventHeader) ? eventHeader[0] : eventHeader) ?? "unknown";
        const deliveryId =
          (Array.isArray(deliveryHeader) ? deliveryHeader[0] : deliveryHeader) ?? "unknown";

        const payload: unknown = JSON.parse(rawBody.toString("utf8"));
        if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
          sendJson(res, 400, { error: "Invalid GitHub webhook payload" });
          return;
        }
        const data = payload as Record<string, unknown>;
        sendJson(res, 202, { ok: true, deliveryId, event });
        if (event !== "push" || (data.forced !== true && !isDuplicatePush(deliveryId, data))) {
          queueWebhookDelivery({ deliveryId, event, payload: data });
        }
      } catch (err) {
        const status = (err as { status?: number }).status ?? 400;
        sendJson(res, status, { error: "Invalid GitHub webhook request" });
      }
      return;
    }

    sendJson(res, 404, { error: "Not found" });
  });

  return {
    server,
    config,
    events,
    addGitHubWebhookListener: (listener) => {
      githubListeners.push(listener);
    },
    close: async () => {
      await mcpHandler.close();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      await Promise.allSettled(pendingDeliveries);
    },
  };
}

// Start directly when executed as the entrypoint.
const isDirectRun =
  process.argv[1] &&
  import.meta.url === new URL(`file://${process.argv[1]}`).href;

if (isDirectRun) {
  const config = loadConfig();
  const app = createHostedMcpApp(config, {
    forkOperations: { createFork, getUpdate, applyUpdate, installPack, getBaseChanges, getForkProvenance },
    demoTrigger: handleDemoTrigger,
  });

  app.server.listen(config.port, config.host, () => {
    console.log(
      `[structure-hosted-mcp] listening on http://${config.host}:${config.port} (mcp=/mcp, health=/health)`,
    );
    if (!config.mcpAuthToken) {
      console.log("[structure-hosted-mcp] MCP_AUTH_TOKEN unset — /mcp is open for development");
    }
  });

  const shutdown = () => {
    console.log("[structure-hosted-mcp] shutting down...");
    void app.close().finally(() => process.exit(0));
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
