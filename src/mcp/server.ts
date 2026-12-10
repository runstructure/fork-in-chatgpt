import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/server";
import { OpenAIExtensions } from "@openai/mcp-extensions/server";
import { z } from "zod";
import type { ServerConfig } from "../config.ts";
import type { EventRegistry } from "../events/registry.ts";
import { isForkBaseRepo } from "../fork/bases.ts";
import {
  createPullRequest,
  getRepoDefaultBranch,
  listOpenPullRequests,
  normalizeRepo,
  normalizeRepoRelativePath,
  runGit,
  withClonedRepo,
} from "../github.ts";
import { runStructureCheck } from "../structure_cli.ts";

export interface McpRuntimeDeps {
  config: ServerConfig;
  events: EventRegistry;
  extensions?: McpServerExtension[];
}

export interface McpServerExtension {
  name: string;
  register: (ctx: {
    server: McpServer;
    openai: OpenAIExtensions;
    config: ServerConfig;
    events: EventRegistry;
  }) => void;
}

export function registerCoreEvents(events: EventRegistry): void {
  events.registerEvent({
    name: "company.push",
    description:
      "Fired when a Structure company repository on GitHub receives a push to its default branch.",
    deliveryModes: ["webhook"],
    inputSchema: {
      type: "object",
      properties: {
        repo: {
          type: "string",
          description: 'GitHub repository in "owner/repo" format to watch.',
        },
      },
      required: ["repo"],
      additionalProperties: false,
    },
    payloadSchema: {
      type: "object",
      properties: {
        repo: { type: "string" },
        ref: { type: "string" },
        commit: { type: "string" },
        commits: { type: "array", items: { type: "string" } },
        changedFiles: { type: "array", items: { type: "string" } },
      },
      required: ["repo", "ref", "commit"],
      additionalProperties: false,
    },
    matches: (args, data) => {
      const target = typeof args.repo === "string" ? args.repo.toLowerCase() : null;
      const incoming = typeof data.repo === "string" ? data.repo.toLowerCase() : null;
      return !target || target === incoming;
    },
  });
}

function resolveRepo(inputRepo: string | undefined, config: ServerConfig): string {
  const chosen = inputRepo?.trim() || config.githubDefaultRepo;
  if (!chosen) {
    throw new Error(
      'Missing "repo" parameter (expected "owner/repo") and GITHUB_DEFAULT_REPO is not configured.',
    );
  }
  const repo = normalizeRepo(chosen);
  if (isForkBaseRepo(repo)) {
    throw new Error("General-purpose company tools are disabled for fork bases.");
  }
  return repo;
}

export function createStructureMcpServer(deps: McpRuntimeDeps): McpServer {
  const { config, events, extensions = [] } = deps;

  const server = new McpServer({
    name: "structure-hosted-mcp",
    title: "Structure",
    version: "0.1.0",
    icons: [
      {
        src: `${config.publicBaseUrl}/icon-light.svg`,
        mimeType: "image/svg+xml",
        theme: "light",
      },
      {
        src: `${config.publicBaseUrl}/icon-dark.svg`,
        mimeType: "image/svg+xml",
        theme: "dark",
      },
    ],
  });

  const openai = new OpenAIExtensions(server);

  // Bind general-purpose MCP Events (events/list, events/subscribe, events/unsubscribe).
  events.bindToServer(server);

  // 1. check — Hosted counterpart to `structure mcp`'s `check` verb.
  server.registerTool(
    "check",
    {
      title: "Check Structure company documents",
      description:
        "Validate a GitHub-hosted Structure company repository against its declared types, rules, " +
        "links, and voices using `structure check`. Optionally pass `path` and `content` to grade " +
        "a candidate document edit in place before proposing it.",
      inputSchema: z.object({
        repo: z
          .string()
          .optional()
          .describe('GitHub repository in "owner/repo" format. Defaults to GITHUB_DEFAULT_REPO.'),
        path: z
          .string()
          .optional()
          .describe("Optional repo-relative document path to scope or grade."),
        content: z
          .string()
          .optional()
          .describe("Optional candidate document content to check in place at `path`."),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ repo, path: docPath, content }) => {
      const slug = resolveRepo(repo, config);
      const safePath = docPath ? normalizeRepoRelativePath(docPath) : undefined;
      if (content !== undefined && !safePath) {
        throw new Error('Passing "content" requires "path".');
      }

      const result = await withClonedRepo(
        config.workDir,
        slug,
        config.githubToken,
        async (repoDir) => {
          if (safePath && content !== undefined) {
            const abs = path.join(repoDir, safePath);
            await fs.mkdir(path.dirname(abs), { recursive: true });
            await fs.writeFile(abs, content, "utf8");
          }
          return await runStructureCheck(config.structureBin, repoDir, safePath);
        },
        { depth: 1 },
      );

      const summary = result.rawJson ?? {
        ok: result.ok,
        exitCode: result.exitCode,
        stdout: result.stdout.trim(),
        stderr: result.stderr.trim(),
      };

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ repo: slug, path: safePath ?? null, check: summary }, null, 2),
          },
        ],
      };
    },
  );

  // 2. status — Hosted counterpart to `structure mcp`'s `status` verb.
  server.registerTool(
    "status",
    {
      title: "Check open proposals on a Structure company repository",
      description:
        "Report open proposals (pull requests) waiting for review on a GitHub-hosted Structure " +
        "company repository. Read-only; does not validate documents (use `check` for validation).",
      inputSchema: z.object({
        repo: z
          .string()
          .optional()
          .describe('GitHub repository in "owner/repo" format. Defaults to GITHUB_DEFAULT_REPO.'),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ repo }) => {
      const slug = resolveRepo(repo, config);
      const [meta, prs] = await Promise.all([
        getRepoDefaultBranch(slug, config.githubToken),
        listOpenPullRequests(slug, config.githubToken),
      ]);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                repo: meta.fullName,
                url: meta.url,
                defaultBranch: meta.defaultBranch,
                openProposals: prs.length,
                proposals: prs,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  // 3. propose — Hosted counterpart to `structure mcp`'s `propose` verb.
  server.registerTool(
    "propose",
    {
      title: "Propose a document change to a Structure company repository",
      description:
        "Open a reviewable proposal (branch + GitHub Pull Request) with a document edit in a " +
        "GitHub-hosted Structure company repository, after running `structure check` on the change.",
      inputSchema: z.object({
        repo: z
          .string()
          .optional()
          .describe('GitHub repository in "owner/repo" format. Defaults to GITHUB_DEFAULT_REPO.'),
        path: z.string().describe("Repo-relative path of the document to add or update."),
        content: z.string().describe("Full Markdown/YAML content for the proposed document."),
        title: z.string().min(3).describe("Short proposal title (used for commit and PR title)."),
        rationale: z
          .string()
          .optional()
          .describe("Why this change is proposed (included in the PR body)."),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ repo, path: docPath, content, title, rationale }) => {
      if (!config.githubToken) {
        throw new Error("GITHUB_TOKEN must be configured on the server to open proposals.");
      }
      const slug = resolveRepo(repo, config);
      const safePath = normalizeRepoRelativePath(docPath);
      const meta = await getRepoDefaultBranch(slug, config.githubToken);

      const branchSlug = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40) || "change";
      const branch = `structure/propose/${branchSlug}-${crypto.randomBytes(3).toString("hex")}`;

      const checkOutcome = await withClonedRepo(
        config.workDir,
        slug,
        config.githubToken,
        async (repoDir) => {
          await runGit(repoDir, ["checkout", "-b", branch]);
          const abs = path.join(repoDir, safePath);
          await fs.mkdir(path.dirname(abs), { recursive: true });
          await fs.writeFile(abs, content, "utf8");

          const checkResult = await runStructureCheck(config.structureBin, repoDir, safePath);

          await runGit(repoDir, ["config", "user.name", "Structure MCP"]);
          await runGit(repoDir, ["config", "user.email", "mcp@runstructure.com"]);
          await runGit(repoDir, ["add", "--", safePath]);
          await runGit(repoDir, ["commit", "--no-verify", "-m", title]);
          await runGit(repoDir, ["push", "-u", "origin", branch], config.githubToken);

          return checkResult;
        },
        { depth: 1, ref: meta.defaultBranch },
      );

      const prBody = [
        rationale?.trim() || "Proposed via Structure Hosted MCP.",
        "",
        "### Structure Check",
        `Exit code: \`${checkOutcome.exitCode}\` (\`${safePath}\`)`,
      ].join("\n");

      const pr = await createPullRequest({
        repo: slug,
        title,
        body: prBody,
        head: branch,
        base: meta.defaultBranch,
        token: config.githubToken,
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                repo: slug,
                branch,
                path: safePath,
                pullRequest: pr,
                checkOk: checkOutcome.ok,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  // Mount any pluggable extensions (tools, UI resources, mentions, events).
  for (const ext of extensions) {
    ext.register({ server, openai, config, events });
  }

  return server;
}
