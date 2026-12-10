import { z } from "zod";
import {
  engagementBrief,
  engagementChangeControl,
  engagementConventions,
  engagementWorkspace,
  recommendationCriteria,
  recommendationDraft,
} from "../demo/engagement_workspace.ts";
import { classifyFile, prose } from "../fork/classify.ts";
import type { McpServerExtension } from "../mcp/server.ts";

const readOnly = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const sourceSchema = z.object({
  kind: z.literal("synthetic_workspace"),
  workspace: z.literal(engagementWorkspace),
  paths: z.array(z.string()),
});

const revisionSchema = z.enum(["first-draft", "revised"]);
const reviewCheckSchema = z.discriminatedUnion("status", [
  z.object({ criterion: z.string(), requirement: z.string(), status: z.literal("missing") }),
  z.object({
    criterion: z.string(),
    requirement: z.string(),
    status: z.literal("present_for_review"),
    excerpt: z.string(),
  }),
]);

function source(...paths: string[]): z.infer<typeof sourceSchema> {
  return { kind: "synthetic_workspace", workspace: engagementWorkspace, paths };
}

function sections(markdown: string): Map<string, string> {
  const [, ...blocks] = markdown.split(/^## /m);
  return new Map(blocks.map((block) => {
    const newline = block.indexOf("\n");
    return newline === -1
      ? [block.trim(), ""]
      : [block.slice(0, newline).trim(), block.slice(newline + 1).trim()];
  }));
}

function operatingSections(doc: { path: string; markdown: string }): Map<string, string> {
  if (classifyFile(doc.path, doc.markdown) !== "runs") {
    throw new Error("The example requires a shareable Structure operating document.");
  }
  return sections(prose(doc.markdown));
}

export const engagementExamples: McpServerExtension = {
  name: "engagement-examples",
  register({ server }) {
    server.registerTool("draft_engagement_kickoff", {
      title: "Draft a sample engagement kickoff",
      description: "Draft a kickoff from the fictional Fernport Consulting Engagement workspace's brief, working conventions, and change-control procedure. Uses bundled synthetic documents only.",
      inputSchema: z.strictObject({}),
      outputSchema: z.object({ status: z.literal("draft"), source: sourceSchema, markdown: z.string() }),
      annotations: readOnly,
    }, () => {
      const brief = operatingSections(engagementBrief);
      const conventions = operatingSections(engagementConventions);
      const changeControl = operatingSections(engagementChangeControl);
      const agenda = [...brief, ...conventions, ...changeControl];
      const documents = source(engagementBrief.path, engagementConventions.path, engagementChangeControl.path);
      const markdown = [
        `# Kickoff draft · ${engagementWorkspace}`,
        `Fictional Consulting Engagement example based on ${documents.paths.map((path) => `\`${path}\``).join(", ")}.`,
        ...agenda.map(([heading, body]) => `## ${heading}\n${body}`),
      ].join("\n\n");

      return {
        structuredContent: {
          status: "draft" as const,
          source: documents,
          markdown,
        },
        content: [{ type: "text", text: markdown }],
      };
    });

    server.registerTool("review_engagement_deliverable", {
      title: "Review a sample engagement deliverable",
      description: "Check the fictional Fernport recommendation draft against the workspace's acceptance criteria. Matches draft sections to criteria and flags missing material for the human reviewer.",
      inputSchema: z.strictObject({
        revision: revisionSchema.default("first-draft").describe("Select a bundled synthetic draft. The first draft is missing an early signal."),
      }),
      outputSchema: z.object({
        status: z.enum(["gaps_found", "ready_for_human_review"]),
        source: sourceSchema,
        revision: revisionSchema,
        checks: z.array(reviewCheckSchema),
      }),
      annotations: readOnly,
    }, ({ revision }) => {
      const criteria = operatingSections(recommendationCriteria);
      const draft = sections(recommendationDraft.revisions[revision]);
      const checks = Array.from(criteria, ([criterion, requirement]): z.infer<typeof reviewCheckSchema> => {
        const excerpt = draft.get(criterion);
        return excerpt
          ? { criterion, requirement, status: "present_for_review", excerpt }
          : { criterion, requirement, status: "missing" };
      });
      const hasGaps = checks.some((check) => check.status === "missing");
      const summary = hasGaps
        ? "The recommendation has missing sections."
        : "Every criterion has a corresponding section. The recommendation is ready for human review.";
      const markdown = [
        `# Recommendation review · ${engagementWorkspace}`,
        `Fictional Consulting Engagement example. ${summary}`,
        `Criteria come from \`${recommendationCriteria.path}\`. The ${revision} revision comes from \`${recommendationDraft.path}\`.`,
        checks.map((check) => check.status === "missing"
          ? `- **${check.criterion}** is missing. ${check.requirement}`
          : `- **${check.criterion}** is present for review. ${check.excerpt}`
        ).join("\n"),
      ].join("\n\n");

      return {
        structuredContent: {
          status: hasGaps ? "gaps_found" as const : "ready_for_human_review" as const,
          source: source(recommendationCriteria.path, recommendationDraft.path),
          revision,
          checks,
        },
        content: [{ type: "text", text: markdown }],
      };
    });
  },
};
