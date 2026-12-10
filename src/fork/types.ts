import { z } from "zod";
import { DEMO_BASE_REPO, findForkBase, forkBaseRepos, SEED_TAG, workspaceKinds, type ForkBase } from "./bases.ts";
import { packIds } from "./pack_catalog.ts";

const repoSlug = z.string().regex(/^[a-z\d][a-z\d-]*\/[a-z\d_.-]+$/i);
const count = z.number().int().nonnegative();
const sha = z.string().regex(/^[a-f\d]{40}$/);
const filePaths = z.array(z.string());
const githubUrl = z.url({ protocol: /^https$/, hostname: /^github\.com$/ });

export const forkBaseRepoSchema = z.enum(forkBaseRepos);
const workspaceKindSchema = z.enum(workspaceKinds);
const startModeSchema = z.enum(["template", "blank"]);
export const forkBaseReferenceSchema = z.strictObject({
  base_repo: forkBaseRepoSchema,
  base_name: z.string(),
  seed_tag: z.literal(SEED_TAG),
  seed_sha: sha,
  kind: workspaceKindSchema,
  start: startModeSchema,
});
export type ForkBaseReference = z.infer<typeof forkBaseReferenceSchema>;

const catalogFields = {
  name: z.string(),
  description: z.string(),
  playbook_count: count,
  identity_count: count,
};
export const forkableEntrySchema = z.discriminatedUnion("availability", [
  z.strictObject({
    ...catalogFields,
    availability: z.literal("forkable"),
    base_repo: forkBaseRepoSchema,
    seed_tag: z.literal(SEED_TAG),
    seed_sha: sha,
    kind: workspaceKindSchema,
    start: startModeSchema,
    private_count: count,
  }),
  z.strictObject({ ...catalogFields, availability: z.literal("preview") }),
]);

export const listForkableInputSchema = z.strictObject({});
export const listForkableOutputSchema = z.strictObject({
  entries: z.array(forkableEntrySchema),
});
export const exploreOpenInputSchema = listForkableInputSchema;
export const exploreOpenOutputSchema = listForkableOutputSchema;
export const genesisOpenInputSchema = z.strictObject({
  kind: workspaceKindSchema,
  template_repo: forkBaseRepoSchema.optional().describe("Choose a matching template when the goal is clear. Consulting or client engagement: runstructure/consulting-engagement. AI device fleet: runstructure/ai-device-fleet. Research sprint: runstructure/research-sprint."),
}).refine(({ kind, template_repo }) => {
  if (!template_repo) return true;
  const base = findForkBase(template_repo);
  return base?.kind === kind && base.start === "template";
}, { path: ["template_repo"], message: "Choose a template that matches the company or project kind." });
export const genesisOpenOutputSchema = listForkableOutputSchema.extend({
  start_kind: workspaceKindSchema,
  template_repo: forkBaseRepoSchema.optional(),
});

export const forkInputSchema = z.strictObject({ base_repo: z.string() });
export const FORK_FORM_PRESENTATION = "structure/fork-form";
export const forkAnswersSchema = z.strictObject({
  client_name: z.string().trim().min(1).max(100),
  owner_and_voice: z.string().trim().min(1).max(240),
  about: z.string().trim().min(1).max(1200),
});
export const forkAnswerDefaults = {
  client_name: "Maple Vet Clinic",
  owner_and_voice: "Dr. Priya Raman · Warm, brief, no jargon",
  about: "A two-vet clinic for dogs and cats in Portland.",
} satisfies z.input<typeof forkAnswersSchema>;

const sampleAnswers: Record<ForkBase["repo"], ForkAnswers> = {
  [DEMO_BASE_REPO]: forkAnswerDefaults,
  "runstructure/sundial": {
    client_name: "Clearspan Software",
    owner_and_voice: "Inez Bell · Direct and practical",
    about: "Software that helps regional distributors resolve order exceptions across warehouses.",
  },
  "runstructure/alder-advisory": {
    client_name: "Bracken Advisory",
    owner_and_voice: "Theo Reed · Plainspoken and evidence-led",
    about: "A boutique consultancy helping operations teams decide how to improve capacity and delivery.",
  },
  "runstructure/tideglass-hospitality": {
    client_name: "Lantern Cove Inn",
    owner_and_voice: "Nell Finch · Warm and practical",
    about: "A small waterfront inn offering short stays with easy arrivals and a staffed front desk.",
  },
  "runstructure/ai-device-fleet": {
    client_name: "Harbor AI Lab",
    owner_and_voice: "Fleet operator · Record changes and verify service health",
    about: "Manage local AI workstations, shared CI, and maintenance handoffs for a small team.",
  },
  "runstructure/consulting-engagement": {
    client_name: "Cedarline Capacity Review",
    owner_and_voice: "Engagement lead · Concise and evidence-led",
    about: "Help a fictional service team decide how to handle seasonal demand while keeping delivery predictable.",
  },
  "runstructure/research-sprint": {
    client_name: "Intake Workflow Research",
    owner_and_voice: "Research lead · Cite sources and state uncertainty",
    about: "Find which changes would make intake easier for a fictional team before it commits to a redesign.",
  },
  "runstructure/company-starter": { client_name: "", owner_and_voice: "", about: "" },
  "runstructure/project-starter": { client_name: "", owner_and_voice: "", about: "" },
};

export function forkDefaultsForBase(repo: ForkBase["repo"]): ForkAnswers {
  return sampleAnswers[repo];
}

export const packIdSchema = z.enum(packIds);

export const forkReceiptSchema = z.strictObject({
  base_repo: repoSlug,
  base_name: z.string(),
  base_sha: sha,
  seed_sha: sha.optional(),
  fork_repo: repoSlug,
  fork_url: githubUrl,
  fork_commit_sha: sha,
  fork_branch: z.string().min(1).max(255).optional(),
  workspace_files: z.array(z.strictObject({
    label: z.string().min(1).max(100),
    path: z.string().regex(/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.md$/),
  })).max(6).optional(),
  client_name: z.string(),
  playbook_count: count,
  identity_count: count,
  skipped_private_count: count,
  still_mentions_original: filePaths,
  check_errors: count,
  pack_ids: z.array(packIdSchema),
});

export const forkOutputSchema = z.strictObject({
  status: z.enum(["preview", "cancelled", "unavailable", "forked"]),
  message: z.string(),
  client_name: z.string().optional(),
  base: forkBaseReferenceSchema.optional(),
  receipt: forkReceiptSchema.optional(),
});

export const installPackInputSchema = z.strictObject({
  fork_repo: repoSlug,
  pack_id: packIdSchema,
});
export const installPackOutputSchema = z.strictObject({
  status: z.enum(["installed", "already_installed"]),
  receipt: forkReceiptSchema,
  installed_files: filePaths,
  message: z.string(),
});

const baseChangeSchema = z.strictObject({
  base_repo: repoSlug,
  base_name: z.string(),
  base_sha: sha,
  base_files_pushed: count,
  skipped_private_count: count,
  compare_url: githubUrl,
  commit_url: githubUrl,
  forks_notified_count: count,
  other_forks_notified: z.array(repoSlug),
});

export const baseUpdatedInputSchema = z.strictObject({
  base_repo: forkBaseRepoSchema,
  fork_repo: repoSlug,
});
export const baseUpdatedPayloadSchema = baseChangeSchema.extend({
  fork_repo: repoSlug,
  changed_runs_files: filePaths,
});

export const getUpdateInputSchema = z.strictObject({ fork_repo: repoSlug });
export const getUpdateOutputSchema = baseChangeSchema.extend({
  fork_repo: repoSlug,
  fork_sha: sha,
  up_to_date: z.boolean(),
  changed_runs_files: z.array(z.strictObject({
    path: z.string(),
    change: z.enum(["added", "modified", "removed"]),
    disposition: z.enum(["apply", "skipped_local_edit"]),
    diff_lines: z.array(z.string()),
    explanation: z.string().optional(),
  })),
});

export const applyUpdateInputSchema = getUpdateInputSchema.extend({
  expected_base_sha: sha,
  expected_fork_sha: sha,
});
export const destinationCommitLedgerSchema = baseChangeSchema.extend({
  fork_repo: repoSlug,
  fork_commit_sha: sha,
  applied_files: filePaths,
  skipped_local_edits: filePaths,
  upstream_records_added: z.literal(0),
  check_errors: count,
});
export const applyUpdateOutputSchema = z.strictObject({
  status: z.enum(["applied", "up_to_date", "stale", "blocked"]),
  up_to_date: z.boolean(),
  message: z.string(),
  ledger: destinationCommitLedgerSchema.optional(),
  update: getUpdateOutputSchema.optional(),
});

export type ForkableEntry = z.infer<typeof forkableEntrySchema>;
export type ExploreOpenInput = z.infer<typeof exploreOpenInputSchema>;
export type ExploreOpenOutput = z.infer<typeof exploreOpenOutputSchema>;
export type ListForkableInput = z.infer<typeof listForkableInputSchema>;
export type ListForkableOutput = z.infer<typeof listForkableOutputSchema>;
export type ForkInput = z.infer<typeof forkInputSchema>;
export type ForkAnswers = z.infer<typeof forkAnswersSchema>;
export type ForkReceipt = z.infer<typeof forkReceiptSchema>;
export type ForkOutput = z.infer<typeof forkOutputSchema>;
export type InstallPackInput = z.infer<typeof installPackInputSchema>;
export type InstallPackOutput = z.infer<typeof installPackOutputSchema>;
export type GetUpdateInput = z.infer<typeof getUpdateInputSchema>;
export type GetUpdateOutput = z.infer<typeof getUpdateOutputSchema>;
export type ApplyUpdateInput = z.infer<typeof applyUpdateInputSchema>;
export type ApplyUpdateOutput = z.infer<typeof applyUpdateOutputSchema>;
export type DestinationCommitLedger = z.infer<typeof destinationCommitLedgerSchema>;
export type BaseUpdatedInput = z.infer<typeof baseUpdatedInputSchema>;
export type BaseUpdatedPayload = z.infer<typeof baseUpdatedPayloadSchema>;
