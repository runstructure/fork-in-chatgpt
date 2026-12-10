import { z } from "zod";
import { DEMO_BASE_REPO } from "./bases.ts";
import { packIds } from "./pack_catalog.ts";

const repoSlug = z.string().regex(/^[a-z\d][a-z\d-]*\/[a-z\d_.-]+$/i);
const count = z.number().int().nonnegative();
const sha = z.string().regex(/^[a-f\d]{40}$/);
const filePaths = z.array(z.string());
const githubUrl = z.url({ protocol: /^https$/, hostname: /^github\.com$/ });

export const forkableEntrySchema = z.strictObject({
  name: z.string(),
  description: z.string(),
  availability: z.enum(["forkable", "preview"]),
  base_repo: repoSlug.optional(),
  playbook_count: count,
  identity_count: count,
  private_count: count.optional(),
});

export const listForkableInputSchema = z.strictObject({});
export const listForkableOutputSchema = z.strictObject({
  entries: z.array(forkableEntrySchema),
});
export const exploreOpenInputSchema = listForkableInputSchema;
export const exploreOpenOutputSchema = listForkableOutputSchema;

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

export const packIdSchema = z.enum(packIds);

export const forkReceiptSchema = z.strictObject({
  base_repo: repoSlug,
  base_name: z.string(),
  base_sha: sha,
  fork_repo: repoSlug,
  fork_url: githubUrl,
  fork_commit_sha: sha,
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
  base_repo: z.literal(DEMO_BASE_REPO),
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
