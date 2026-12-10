import { readFile } from "node:fs/promises";
import {
  registerAppTool as registerMcpAppTool,
  RESOURCE_MIME_TYPE,
  type McpUiAppToolConfig,
} from "@modelcontextprotocol/ext-apps/server";
import type { McpServer, ToolCallback } from "@modelcontextprotocol/server";
import type { OpenAIForm, OpenAIUiResourceMetadata } from "@openai/mcp-extensions";
import { requestFormInput } from "@openai/mcp-extensions/server";
import { z } from "zod";
import type { EventRegistry } from "../events/registry.ts";
import { DEMO_BASE_REPO, isForkBaseRepo } from "../fork/bases.ts";
import {
  baseUpdatedInputSchema,
  baseUpdatedPayloadSchema,
  applyUpdateInputSchema,
  applyUpdateOutputSchema,
  exploreOpenInputSchema,
  exploreOpenOutputSchema,
  FORK_FORM_PRESENTATION,
  forkAnswerDefaults,
  forkAnswersSchema,
  forkInputSchema,
  forkOutputSchema,
  getUpdateInputSchema,
  getUpdateOutputSchema,
  installPackInputSchema,
  installPackOutputSchema,
  listForkableInputSchema,
  listForkableOutputSchema,
  type ForkAnswers,
  type ForkOutput,
  type ListForkableOutput,
} from "../fork/types.ts";
import type { ForkRuntime } from "../fork_runtime.ts";
import { normalizeRepo } from "../github.ts";
import type { McpServerExtension } from "../mcp/server.ts";

const FORK_PANEL_URI = "ui://structure/fork-panel";
const UPDATE_CARD_URI = "ui://structure/update-card";
const EXPLORE_URI = "ui://structure/explore";
const EXPLORE_CHAT_URI = "ui://structure/explore/catalog";
const FORM_KEY = "fork_answers";
const formSchema = {
  type: "object",
  properties: {
    client_name: {
      type: "string",
      title: "New client name",
      default: forkAnswerDefaults.client_name,
      minLength: 1,
      maxLength: 100,
    },
    owner_and_voice: {
      type: "string",
      title: "Owner and voice",
      default: forkAnswerDefaults.owner_and_voice,
      minLength: 1,
      maxLength: 240,
    },
    about: {
      type: "string",
      title: "What does the company do?",
      default: forkAnswerDefaults.about,
      minLength: 1,
      maxLength: 1200,
    },
  },
  required: ["client_name", "owner_and_voice", "about"],
} satisfies OpenAIForm;
const submissionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("accept"), content: forkAnswersSchema }),
  z.object({ action: z.enum(["cancel", "decline"]) }),
]);

const catalog: ListForkableOutput = {
  entries: [
    {
      name: "Bright Smile Dental",
      description: "Dental practice operations for client intake, kickoff, and weekly updates.",
      availability: "forkable",
      base_repo: DEMO_BASE_REPO,
      playbook_count: 28,
      identity_count: 5,
      private_count: 6,
    },
    {
      name: "Sundial",
      description: "Operating routines for a four-department software company.",
      availability: "preview",
      playbook_count: 34,
      identity_count: 6,
    },
    {
      name: "Alder Advisory",
      description: "Roles, briefs, and review steps for a boutique consultancy.",
      availability: "preview",
      playbook_count: 19,
      identity_count: 4,
    },
    {
      name: "Tideglass Hospitality",
      description: "Guest check-in, room turnover, and shift handoffs for a small inn.",
      availability: "preview",
      playbook_count: 0,
      identity_count: 0,
    },
    {
      name: "Elm & Ink Studio",
      description: "Creative briefs, design reviews, and asset handoffs for a branding studio.",
      availability: "preview",
      playbook_count: 0,
      identity_count: 0,
    },
    {
      name: "Cedarline Field Services",
      description: "Service dispatch, site checks, and work-order closeout for a field service team.",
      availability: "preview",
      playbook_count: 0,
      identity_count: 0,
    },
  ],
};

function listCatalog() {
  const text = catalog.entries.map((entry) => {
    if (entry.availability === "preview") return `${entry.name} (preview) · ${entry.description}`;

    const counts = [`${entry.playbook_count} operating files`, `${entry.identity_count} identity files`];
    if (entry.private_count !== undefined) counts.push(`${entry.private_count} private records`);
    return [entry.name, ...counts].join(" · ");
  }).join("\n");
  return {
    structuredContent: catalog,
    content: [{ type: "text" as const, text }],
  };
}

// ext-apps types this metadata wrapper against the v1 SDK. At runtime it
// forwards the unchanged handler and schemas to the v2 SDK's registerTool.
const registerAppTool = registerMcpAppTool as unknown as <
  Input extends z.ZodType,
  Output extends z.ZodType,
>(
  server: Pick<McpServer, "registerTool">,
  name: string,
  config: Omit<McpUiAppToolConfig, "inputSchema" | "outputSchema"> & {
    inputSchema: Input;
    outputSchema: Output;
  },
  handler: ToolCallback<Input, Output>,
) => void;

function forkResult(result: ForkOutput, confirmation?: { url: string; token: string }) {
  return {
    structuredContent: result,
    content: [{ type: "text" as const, text: result.message }],
    ...(confirmation && { _meta: { forkConfirmation: confirmation } }),
  };
}

function forkPreview(confirmation?: { url: string; token: string }, requiresReview = false, answers?: ForkAnswers) {
  const result = forkResult({
    status: "preview",
    client_name: answers?.client_name ?? forkAnswerDefaults.client_name,
    message: requiresReview
      ? "Select Review client details in the fork card to continue setup."
      : confirmation
        ? "The prefilled client details are ready. Review them in the fork card before creating the repository."
        : "The prefilled client details are ready to preview in the fork card.",
  }, confirmation);
  return requiresReview || answers ? {
    ...result,
    _meta: {
      ...result._meta,
      ...(requiresReview && { reviewClientDetails: true }),
      ...(answers && { forkFormAnswers: answers }),
    },
  } : result;
}

const forkHandler = (runtime?: ForkRuntime): ToolCallback<typeof forkInputSchema, typeof forkOutputSchema> => async (
  { base_repo },
  context,
) => {
  try {
    if (!isForkBaseRepo(normalizeRepo(base_repo))) {
      return forkResult({ status: "unavailable", message: "Choose a base from list_forkable." });
    }
  } catch {
    return forkResult({ status: "unavailable", message: "Choose a base from list_forkable." });
  }

  const response = context.mcpReq.inputResponses?.[FORM_KEY];
  try {
    const form = requestFormInput(context, {
      key: FORM_KEY,
      mode: "form",
      message: "Tell us about the company you’re creating from Bright Smile Dental.",
      requestedSchema: formSchema,
    });
    if ("resultType" in form) {
      if (context.mcpReq._meta?.[FORK_FORM_PRESENTATION] === "in-card") {
        return forkPreview(runtime?.issueConfirmation());
      }
      const request = form.inputRequests?.[FORM_KEY];
      if (request?.method === "elicitation/create" && request.params.mode === "form") {
        // These fields also fit the core MCP schema. Include them for hosts
        // that render elicitation from requestedSchema.
        request.params.requestedSchema = formSchema;
      }
      return form;
    }
  } catch {
    if (response === undefined) {
      return forkPreview(runtime?.issueConfirmation());
    }
  }

  // Each retry carries its own capabilities. Validate the actual reply even
  // when that retry omits the OpenAI elicitation capability.
  const submission = submissionSchema.safeParse(response);
  if (!submission.success) {
    const content = response && typeof response === "object" && "content" in response
      ? response.content
      : null;
    const answeredFields = Object.keys(formSchema.properties).filter(
      (field) => content && typeof content === "object" && Object.hasOwn(content, field),
    );
    console.warn("[fork] incomplete or invalid form response", { answeredFields });
    return forkResult({
      status: "unavailable",
      message: "The form reply was incomplete or invalid. Open Fork again and submit all three fields.",
    }, runtime?.issueConfirmation());
  }

  if (submission.data.action === "cancel") {
    const confirmation = runtime?.issueConfirmation();
    if (confirmation) return forkPreview(confirmation);
  }
  if (submission.data.action !== "accept") {
    const confirmation = runtime?.issueConfirmation();
    if (confirmation) return forkPreview(confirmation, true);
    return forkResult({ status: "cancelled", message: "Fork cancelled." });
  }
  // Native Continue only collects details. The card owns the final write action.
  return forkPreview(runtime?.issueConfirmation(), false, submission.data.content);
};

function registerPanel(server: McpServer, name: string, title: string, uri: string, connectOrigin?: string) {
  const html = new URL(`../../dist/ui/${name}.html`, import.meta.url);
  const meta = {
    "openai/ui": { availableDisplayModes: ["inline", "fullscreen"] } satisfies OpenAIUiResourceMetadata,
    ...(connectOrigin && {
      ui: { csp: { connectDomains: [connectOrigin] } },
      "openai/widgetCSP": { connect_domains: [connectOrigin] },
    }),
  };
  const resourceName = `structure-${new URL(uri).pathname.slice(1).replaceAll("/", "-")}`;
  server.registerResource(resourceName, uri, {
    title,
    mimeType: RESOURCE_MIME_TYPE,
    _meta: meta,
  }, async (resource) => ({
    contents: [{
      uri: resource.href,
      mimeType: RESOURCE_MIME_TYPE,
      text: await readFile(html, "utf8"),
      _meta: meta,
    }],
  }));
}

export function createForkPlugin(runtime?: ForkRuntime): McpServerExtension {
  return {
    name: "structure-fork",
    register({ server, config }) {
      const confirmationOrigin = new URL(config.publicBaseUrl).origin;
      registerPanel(server, "fork-panel", "Structure Fork", FORK_PANEL_URI, confirmationOrigin);
      registerPanel(server, "explore", "Company Explore", EXPLORE_URI, confirmationOrigin);
      registerPanel(server, "explore", "Company Explore", EXPLORE_CHAT_URI, confirmationOrigin);
      if (runtime) registerPanel(server, "update-card", "Structure Update", UPDATE_CARD_URI);

      registerAppTool(server, "explore.open", {
        title: "Company Explore",
        description: "Browse company templates and open a new client fork.",
        inputSchema: exploreOpenInputSchema,
        outputSchema: exploreOpenOutputSchema,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
        _meta: {
          ui: { resourceUri: EXPLORE_URI, visibility: ["app"] },
          "openai/ui": { entrypoints: [{ type: "global" }] },
        },
      }, listCatalog);

      registerAppTool(server, "list_forkable", {
        title: "List company templates",
        description: "Open Company Explore in chat and list available company templates with their operating, identity, and private record counts.",
        inputSchema: listForkableInputSchema,
        outputSchema: listForkableOutputSchema,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
        _meta: { ui: { resourceUri: EXPLORE_CHAT_URI } },
      }, listCatalog);

      registerAppTool(server, "fork", {
        title: "Fork a company",
        description: "Open the company form and create a new company from the selected template after approval.",
        inputSchema: forkInputSchema,
        outputSchema: forkOutputSchema,
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
        _meta: { ui: { resourceUri: FORK_PANEL_URI } },
      }, forkHandler(runtime));
      if (!runtime) return;

      const installPack = runtime.operations.installPack;
      if (installPack) {
        registerAppTool(server, "install_pack", {
          title: "Install a workflow pack",
          description: "Install Go-to-market (GTM), Referral Partners, or Team Onboarding on the selected fork after the user approves installation.",
          inputSchema: installPackInputSchema,
          outputSchema: installPackOutputSchema,
          annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
          _meta: { ui: { resourceUri: FORK_PANEL_URI } },
        }, async (input) => {
          try {
            const result = installPackOutputSchema.parse(await installPack(config, input));
            return {
              content: [{ type: "text", text: result.message }],
              structuredContent: result,
            };
          } catch {
            return {
              isError: true,
              content: [{ type: "text", text: "The pack could not be installed. Check access to the fork and whether its files overlap with the pack." }],
            };
          }
        });
      }

      registerAppTool(server, "get_update", {
        title: "Review upstream update",
        description: "Show the shareable upstream changes for a Structure fork and pin both revisions.",
        inputSchema: getUpdateInputSchema,
        outputSchema: getUpdateOutputSchema,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
        _meta: { ui: { resourceUri: UPDATE_CARD_URI } },
      }, async ({ fork_repo }) => {
        try {
          const update = await runtime.operations.getUpdate(config, fork_repo);
          const result = getUpdateOutputSchema.parse({
            ...update,
            ...runtime.notifications(update.base_sha, update.fork_repo),
          });
          return {
            content: [{
              type: "text",
              text: result.up_to_date
                ? `${result.fork_repo} is up to date.`
                : `Review ${result.changed_runs_files.length} shareable changes for ${result.fork_repo}. ${result.skipped_private_count} private files excluded. Base ${result.base_sha}, fork ${result.fork_sha}.`,
            }],
            structuredContent: result,
          };
        } catch {
          return {
            isError: true,
            content: [{ type: "text", text: "Unable to read the upstream update. Check the fork and its GitHub access." }],
          };
        }
      });

      registerAppTool(server, "apply_update", {
        title: "Apply approved upstream update",
        description: "Apply only the reviewed upstream changes at the exact base and fork revisions.",
        inputSchema: applyUpdateInputSchema,
        outputSchema: applyUpdateOutputSchema,
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
        _meta: { ui: { resourceUri: UPDATE_CARD_URI } },
      }, async (input) => {
        try {
          const result = await runtime.operations.applyUpdate(config, input);
          const { ledger, update } = result;
          return {
            content: [{ type: "text", text: result.message }],
            structuredContent: applyUpdateOutputSchema.parse({
              ...result,
              ...(ledger && { ledger: { ...ledger, ...runtime.notifications(ledger.base_sha, ledger.fork_repo) } }),
              ...(update && { update: { ...update, ...runtime.notifications(update.base_sha, update.fork_repo) } }),
            }),
          };
        } catch {
          const message = "The update could not be applied. Refresh the review before retrying.";
          return {
            isError: true,
            content: [{ type: "text", text: message }],
            structuredContent: { status: "blocked", up_to_date: false, message },
          };
        }
      });
    },
  };
}

export function registerForkEvents(events: EventRegistry, runtime?: ForkRuntime): void {
  events.registerEvent({
    name: "base.updated",
    description: "An upstream update to operating files is available for a forked company.",
    deliveryModes: ["webhook"],
    inputSchema: z.toJSONSchema(baseUpdatedInputSchema),
    payloadSchema: z.toJSONSchema(baseUpdatedPayloadSchema),
    parseArguments: (args) => {
      const parsed = baseUpdatedInputSchema.parse(args);
      return { ...parsed, fork_repo: parsed.fork_repo.toLowerCase() };
    },
    validateArguments: runtime && (async (args) => {
      const parsed = baseUpdatedInputSchema.parse(args);
      try {
        const fork = await runtime.operations.getForkProvenance(runtime.config, parsed.fork_repo);
        if (fork.base_repo === parsed.base_repo && fork.fork_repo === parsed.fork_repo) return;
      } catch {
        // GitHub and manifest errors can contain details outside the event contract.
      }
      throw new Error("Subscribe with a Structure fork of this base that the server can read.");
    }),
    matches: (args, data) => args.base_repo === data.base_repo && args.fork_repo === data.fork_repo,
  });
}
