import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { ServerConfig } from "./config.ts";
import { DEMO_BASE_REPO } from "./fork/bases.ts";
import {
  forkAnswersSchema,
  forkReceiptSchema,
  type ApplyUpdateInput,
  type ApplyUpdateOutput,
  type BaseUpdatedPayload,
  type ForkAnswers,
  type ForkOutput,
  type ForkReceipt,
  type GetUpdateOutput,
  type InstallPackInput,
  type InstallPackOutput,
} from "./fork/types.ts";

type BaseChanges = Pick<BaseUpdatedPayload,
  "base_files_pushed" | "skipped_private_count" | "compare_url" | "commit_url" | "changed_runs_files"
>;

export interface ForkOperations {
  createFork(config: ServerConfig, repo: string, answers: ForkAnswers): Promise<ForkReceipt>;
  getUpdate(config: ServerConfig, repo: string): Promise<GetUpdateOutput>;
  applyUpdate(config: ServerConfig, input: ApplyUpdateInput): Promise<ApplyUpdateOutput>;
  installPack?(config: ServerConfig, input: InstallPackInput): Promise<InstallPackOutput>;
  getBaseChanges(config: ServerConfig, repo: string, before: string, after: string): Promise<BaseChanges>;
  getForkProvenance(config: ServerConfig, repo: string): Promise<{
    base_repo: string;
    base_commit: string;
    fork_repo: string;
  }>;
}

export const FORK_CONFIRMATION_PATH = "/fork/confirm";
export const forkConfirmationInput = z.strictObject({
  token: z.string().regex(/^[\w-]{43}$/),
  answers: forkAnswersSchema,
});

interface Confirmation {
  expires: number;
  submission?: { key: string; result: Promise<ForkOutput> };
}

const CONFIRMATION_TTL = 10 * 60_000;
const CONFIRMATION_LIMIT = 512;
const UPDATE_HISTORY_LIMIT = 256;

export class ForkRuntime {
  private readonly confirmations = new Map<string, Confirmation>();
  private readonly deliveries = new Map<string, ReadonlySet<string>>();
  readonly config: ServerConfig;
  readonly operations: ForkOperations;

  constructor(config: ServerConfig, operations: ForkOperations) {
    this.config = config;
    this.operations = operations;
  }

  issueConfirmation(): { url: string; token: string } | undefined {
    if (!this.config.githubToken) return;
    const now = Date.now();
    for (const [token, confirmation] of this.confirmations) {
      if (confirmation.expires <= now) this.confirmations.delete(token);
    }
    if (this.confirmations.size >= CONFIRMATION_LIMIT) return;
    const token = randomBytes(32).toString("base64url");
    this.confirmations.set(token, { expires: now + CONFIRMATION_TTL });
    return { url: new URL(FORK_CONFIRMATION_PATH, this.config.publicBaseUrl).href, token };
  }

  confirm(token: string, answers: ForkAnswers): Promise<ForkOutput> | undefined {
    const confirmation = this.confirmations.get(token);
    if (!confirmation || confirmation.expires <= Date.now()) return;
    const key = createHash("sha256").update(JSON.stringify(answers)).digest("hex");
    if (confirmation.submission) {
      return confirmation.submission.key === key ? confirmation.submission.result : undefined;
    }
    const result = this.fork(answers);
    confirmation.submission = { key, result };
    return result;
  }

  async fork(answers: ForkAnswers): Promise<ForkOutput> {
    if (!this.config.githubToken) {
      return {
        status: "preview",
        client_name: answers.client_name,
        message: `Fork preview for ${answers.client_name}. No repository was created.`,
      };
    }
    try {
      const receipt = forkReceiptSchema.parse(
        await this.operations.createFork(this.config, DEMO_BASE_REPO, answers),
      );
      return {
        status: "forked",
        client_name: receipt.client_name,
        message: `Created ${receipt.client_name} in ${receipt.fork_repo} with ${receipt.playbook_count} playbook files and ${receipt.check_errors} check errors.`,
        receipt,
      };
    } catch {
      console.error("[fork] company fork failed");
      return {
        status: "unavailable",
        message: "The fork could not be created. Check GitHub access and the company playbook before retrying.",
      };
    }
  }

  recordDeliveries(baseSha: string, forks: ReadonlySet<string>): void {
    this.deliveries.set(baseSha, forks);
    if (this.deliveries.size > UPDATE_HISTORY_LIMIT) {
      const oldest = this.deliveries.keys().next().value;
      if (oldest) this.deliveries.delete(oldest);
    }
  }

  notifications(baseSha: string, forkRepo: string) {
    const delivered = this.deliveries.get(baseSha);
    return {
      forks_notified_count: delivered?.size ?? 0,
      other_forks_notified: [...delivered ?? []].filter((repo) => repo !== forkRepo).sort(),
    };
  }
}
