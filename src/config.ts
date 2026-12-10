import os from "node:os";
import path from "node:path";

export interface ServerConfig {
  port: number;
  host: string;
  publicBaseUrl: string;
  githubToken: string | null;
  githubWebhookSecret: string | null;
  demoTriggerToken: string | null;
  githubDefaultRepo: string | null;
  mcpAuthToken: string | null;
  structureBin: string;
  dataDir: string;
  workDir: string;
  allowPrivateCallbacks: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const portRaw = env.PORT?.trim();
  const port = portRaw ? Number.parseInt(portRaw, 10) : 8080;
  if (!Number.isFinite(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid PORT: ${portRaw}`);
  }

  return {
    port,
    host: env.HOST?.trim() || "0.0.0.0",
    publicBaseUrl: (env.PUBLIC_BASE_URL?.trim() || "https://mcp.runstructure.com").replace(/\/+$/, ""),
    githubToken: env.GITHUB_TOKEN?.trim() || null,
    githubWebhookSecret: env.GITHUB_WEBHOOK_SECRET?.trim() || null,
    demoTriggerToken: env.DEMO_TRIGGER_TOKEN?.trim() || null,
    githubDefaultRepo: env.GITHUB_DEFAULT_REPO?.trim() || null,
    mcpAuthToken: env.MCP_AUTH_TOKEN?.trim() || null,
    structureBin: env.STRUCTURE_BIN?.trim() || "structure",
    dataDir: env.DATA_DIR?.trim() || path.resolve(process.cwd(), ".data"),
    workDir: env.WORK_DIR?.trim() || path.join(os.tmpdir(), "structure-hosted-mcp"),
    allowPrivateCallbacks: env.ALLOW_PRIVATE_CALLBACKS === "1",
  };
}
