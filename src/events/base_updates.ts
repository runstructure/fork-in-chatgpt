import { findForkBase } from "../fork/bases.ts";
import { baseUpdatedPayloadSchema } from "../fork/types.ts";
import type { ForkRuntime } from "../fork_runtime.ts";
import type { GitHubWebhookListener } from "../server.ts";
import type { EventRegistry } from "./registry.ts";

const GIT_SHA = /^[\da-f]{40}$/;
const ZERO_SHA = "0".repeat(40);

export function deliverBaseUpdates(events: EventRegistry, runtime: ForkRuntime): GitHubWebhookListener {
  return async ({ event, payload }) => {
    if (event !== "push" || payload.forced === true) return;
    const repo = payload.repository as { full_name?: string; default_branch?: string } | undefined;
    if (typeof repo?.full_name !== "string") return;
    const base = findForkBase(repo.full_name);
    if (!base) return;
    if (payload.ref !== `refs/heads/${repo.default_branch ?? "main"}`) return;
    const { before, after } = payload;
    if (typeof before !== "string" || typeof after !== "string") return;
    if (!GIT_SHA.test(before) || !GIT_SHA.test(after) || before === ZERO_SHA || after === ZERO_SHA) return;

    const subscriptions = await events.store.listByEvent("base.updated");
    const forks = [...new Set(subscriptions.flatMap((sub) => {
      const { base_repo, fork_repo } = sub.arguments;
      return base_repo === base.repo && typeof fork_repo === "string" ? [fork_repo] : [];
    }))].sort();
    if (forks.length === 0) return;

    const changes = await runtime.operations.getBaseChanges(runtime.config, base.repo, before, after);
    if (changes.changed_runs_files.length === 0) return;

    const notified = new Set<string>();
    runtime.recordDeliveries(base.repo, after, notified);
    await Promise.all(forks.map(async (forkRepo) => {
      const payload = baseUpdatedPayloadSchema.parse({
        ...changes,
        base_repo: base.repo,
        base_name: base.name,
        base_sha: after,
        fork_repo: forkRepo,
        forks_notified_count: forks.length,
        other_forks_notified: forks.filter((repo) => repo !== forkRepo),
      });
      const deliveries = await events.emit("base.updated", payload);
      if (deliveries.some((delivery) => delivery.ok)) notified.add(forkRepo);
    }));
    console.log(`[mcp-events] base.updated delivered ${notified.size}/${forks.length}`);
  };
}
