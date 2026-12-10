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
  forkAnswersSchema,
  forkInputSchema,
  forkOutputSchema,
  listForkableInputSchema,
  listForkableOutputSchema,
  type ForkOutput,
  type ListForkableOutput,
} from "../fork/types.ts";
import { normalizeRepo } from "../github.ts";
import type { McpServerExtension } from "../mcp/server.ts";

const FORK_PANEL_URI = "ui://structure/fork-panel";
const FORK_PANEL_HTML = new URL("../../dist/ui/fork-panel.html", import.meta.url);
const FORM_KEY = "fork_answers";
const defaults = {
  client_name: "Maple Vet Clinic",
  owner_and_voice: "Dr. Priya Raman · Warm, brief, no jargon",
  about: "A two-vet clinic for dogs and cats in Portland.",
};
const formSchema = {
  type: "object",
  properties: {
    client_name: {
      type: "string",
      title: "New client name",
      default: defaults.client_name,
      minLength: 1,
      maxLength: 100,
    },
    owner_and_voice: {
      type: "string",
      title: "Owner and voice",
      default: defaults.owner_and_voice,
      minLength: 1,
      maxLength: 240,
    },
    about: {
      type: "string",
      title: "What does the company do?",
      default: defaults.about,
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
  entries: [{
    name: "Bright Smile Dental",
    description: "Client intake, kickoff, and weekly update playbook.",
    availability: "forkable",
    base_repo: DEMO_BASE_REPO,
    playbook_count: 28,
    identity_count: 5,
    private_count: 6,
  }],
};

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

function forkResult(result: ForkOutput) {
  return {
    structuredContent: result,
    content: [{ type: "text" as const, text: result.message }],
  };
}

const handleFork: ToolCallback<typeof forkInputSchema, typeof forkOutputSchema> = (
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
      return forkResult({
        status: "preview",
        client_name: defaults.client_name,
        message: "This client lacks native form support. Showing the fork preview with demo defaults.",
      });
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
    });
  }

  if (submission.data.action !== "accept") {
    return forkResult({ status: "cancelled", message: "Fork cancelled." });
  }
  const { client_name } = submission.data.content;
  return forkResult({
    status: "preview",
    client_name,
    message: `Fork preview for ${client_name}. No repository was created.`,
  });
};

export const forkPlugin: McpServerExtension = {
  name: "structure-fork",
  register({ server }) {
    server.registerResource("structure-fork-panel", FORK_PANEL_URI, {
      title: "Structure Fork",
      mimeType: RESOURCE_MIME_TYPE,
    }, async (uri) => ({
      contents: [{
        uri: uri.href,
        mimeType: RESOURCE_MIME_TYPE,
        text: await readFile(FORK_PANEL_HTML, "utf8"),
        _meta: {
          "openai/ui": {
            availableDisplayModes: ["inline", "fullscreen"],
          } satisfies OpenAIUiResourceMetadata,
        },
      }],
    }));

    server.registerTool("list_forkable", {
      title: "List forkable companies",
      description: "List available company playbooks and their playbook, identity, and private record counts.",
      inputSchema: listForkableInputSchema,
      outputSchema: listForkableOutputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    }, () => ({
      structuredContent: catalog,
      content: [{
        type: "text",
        text: "Bright Smile Dental · 28 playbook files · 5 identity files · 6 private records.",
      }],
    }));

    registerAppTool(server, "fork", {
      title: "Fork a company",
      description: "Open the native form and preview a new company based on a forkable playbook.",
      inputSchema: forkInputSchema,
      outputSchema: forkOutputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      _meta: { ui: { resourceUri: FORK_PANEL_URI } },
    }, handleFork);
  },
};

export function registerForkEvents(events: EventRegistry): void {
  events.registerEvent({
    name: "base.updated",
    description: "A shareable playbook update is available for a forked company.",
    deliveryModes: ["webhook"],
    inputSchema: z.toJSONSchema(baseUpdatedInputSchema),
    payloadSchema: z.toJSONSchema(baseUpdatedPayloadSchema),
    parseArguments: (args) => {
      const parsed = baseUpdatedInputSchema.parse(args);
      return { ...parsed, fork_repo: parsed.fork_repo.toLowerCase() };
    },
    matches: (args, data) => args.base_repo === data.base_repo && args.fork_repo === data.fork_repo,
  });
}
