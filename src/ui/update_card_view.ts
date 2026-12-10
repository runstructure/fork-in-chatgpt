import type { App } from "@modelcontextprotocol/ext-apps";
import "./update_card.css";
import {
  applyUpdateOutputSchema,
  getUpdateInputSchema,
  getUpdateOutputSchema,
  type ApplyUpdateInput,
  type DestinationCommitLedger,
  type GetUpdateOutput,
} from "../fork/types.ts";
import { handleCardLinks } from "./card_links.ts";

export function mountUpdateCard(app: App, root: HTMLElement) {
  const title = root.querySelector<HTMLHeadingElement>("#update-title")!;
  const status = root.querySelector<HTMLParagraphElement>("#update-status")!;
  const review = root.querySelector<HTMLElement>("#review")!;
  const updateSource = root.querySelector<HTMLElement>("#update-source")!;
  const updateDestination = root.querySelector<HTMLElement>("#update-destination")!;
  const excludedRecords = root.querySelector<HTMLSpanElement>("#excluded-records")!;
  const reviewNotifications = root.querySelector<HTMLSpanElement>("#update-notifications")!;
  const reviewFiles = root.querySelector<HTMLDivElement>("#review-files")!;
  const reviewRevisions = root.querySelector<HTMLDListElement>("#review-revisions")!;
  const reviewBaseSha = root.querySelector<HTMLElement>("#review-base-sha")!;
  const reviewForkSha = root.querySelector<HTMLElement>("#review-fork-sha")!;
  const reviewActions = root.querySelector<HTMLDivElement>("#review-actions")!;
  const applyButton = root.querySelector<HTMLButtonElement>("#apply-update")!;
  const applySpinner = root.querySelector<HTMLElement>("#apply-spinner")!;
  const applyLabel = root.querySelector<HTMLElement>("#apply-label")!;
  const dismissButton = root.querySelector<HTMLButtonElement>("#dismiss-update")!;
  const refreshButton = root.querySelector<HTMLButtonElement>("#refresh-update")!;
  const ledger = root.querySelector<HTMLElement>("#ledger")!;
  const destinationCommit = root.querySelector<HTMLAnchorElement>("#destination-commit")!;
  const sourceCommit = root.querySelector<HTMLAnchorElement>("#source-commit")!;
  const sourceCompare = root.querySelector<HTMLAnchorElement>("#source-compare")!;
  const ledgerSource = root.querySelector<HTMLParagraphElement>("#ledger-source")!;
  const ledgerChecks = root.querySelector<HTMLSpanElement>("#ledger-checks")!;
  const ledgerRecords = root.querySelector<HTMLParagraphElement>("#ledger-records")!;
  const ledgerNotifications = root.querySelector<HTMLParagraphElement>("#ledger-notifications")!;
  const appliedFiles = root.querySelector<HTMLUListElement>("#applied-files")!;
  const noAppliedFiles = root.querySelector<HTMLParagraphElement>("#no-applied-files")!;
  const skippedGroup = root.querySelector<HTMLDivElement>("#skipped-group")!;
  const skippedFiles = root.querySelector<HTMLUListElement>("#skipped-files")!;
  const linkStatus = root.querySelector<HTMLParagraphElement>("#update-link-status")!;
  const backButton = root.querySelector<HTMLButtonElement>("#back-from-update");

  const changeLabels = { added: "Added", modified: "Modified", removed: "Removed" };
  const localEditExplanation = "This file has local edits and will be skipped.";

  let forkRepo: string | undefined;
  let reviewedUpdate: GetUpdateOutput | undefined;
  let connected = false;
  let pendingAction: "apply" | "refresh" | undefined;

  function syncButtons() {
    const busy = pendingAction !== undefined;
    const applying = pendingAction === "apply";
    applyButton.disabled = !connected || busy || !reviewedUpdate || reviewedUpdate.up_to_date;
    applyButton.setAttribute("aria-busy", String(applying));
    applySpinner.hidden = !applying;
    applyLabel.textContent = applying ? "Applying update…" : "Take the update";
    dismissButton.disabled = applyButton.disabled;
    refreshButton.disabled = !connected || busy || !forkRepo;
    if (backButton) backButton.disabled = busy;
  }

  function recordCount(count: number): string {
    return `${count} private ${count === 1 ? "record" : "records"} excluded by type`;
  }

  function notificationCount(count: number): string {
    return `${count} ${count === 1 ? "fork notified" : "forks notified"}`;
  }

  function renderFile(file: GetUpdateOutput["changed_runs_files"][number]) {
    const skipped = file.disposition === "skipped_local_edit";
    const card = document.createElement("article");
    card.className = skipped ? "flow review-file skipped" : "flow review-file";

    const path = document.createElement("h2");
    const filename = document.createElement("code");
    filename.textContent = file.path;
    path.append(filename);

    const disposition = document.createElement("p");
    disposition.className = "disposition";
    disposition.textContent = skipped
      ? `${changeLabels[file.change]} upstream · ${file.explanation || localEditExplanation}`
      : changeLabels[file.change];
    card.append(disposition, path);

    if (file.diff_lines.length) {
      const patch = document.createElement("pre");
      patch.className = "patch";
      for (const line of file.diff_lines) {
        const row = document.createElement("span");
        row.textContent = line;
        if (line.startsWith("+")) row.className = "addition";
        if (line.startsWith("-")) row.className = "removal";
        patch.append(row);
      }
      card.append(patch);
    }
    return card;
  }

  function renderReview(update: GetUpdateOutput, message = "") {
    forkRepo = update.fork_repo;
    reviewedUpdate = update;
    title.textContent = update.up_to_date ? "Company fork up to date" : "Review upstream update";
    status.textContent = message || (update.up_to_date ? "There are no new operating changes to apply." : "");
    updateSource.textContent = update.base_name;
    updateDestination.textContent = update.fork_repo;
    excludedRecords.textContent = recordCount(update.skipped_private_count);
    reviewNotifications.hidden = update.forks_notified_count === 0;
    reviewNotifications.textContent = notificationCount(update.forks_notified_count);
    reviewFiles.replaceChildren(...update.changed_runs_files.map(renderFile));
    reviewBaseSha.textContent = update.base_sha;
    reviewForkSha.textContent = update.fork_sha;
    reviewRevisions.hidden = update.up_to_date;
    review.hidden = false;
    reviewActions.hidden = update.up_to_date;
    refreshButton.hidden = true;
    ledger.hidden = true;
    linkStatus.textContent = "";
    syncButtons();
  }

  function showRefresh(heading: string, message: string, label = "Refresh update") {
    reviewedUpdate = undefined;
    title.textContent = heading;
    status.textContent = message;
    review.hidden = true;
    ledger.hidden = true;
    refreshButton.textContent = label;
    refreshButton.hidden = !forkRepo;
    syncButtons();
  }

  function renderFiles(list: HTMLUListElement, paths: string[]) {
    list.replaceChildren(...paths.map((path) => {
      const item = document.createElement("li");
      const filename = document.createElement("code");
      filename.textContent = path;
      item.append(filename);
      return item;
    }));
  }

  function renderLedger(result: DestinationCommitLedger, message: string) {
    reviewedUpdate = undefined;
    title.textContent = "Destination commit ledger";
    status.textContent = message;
    destinationCommit.href = new URL(`/${result.fork_repo}/commit/${result.fork_commit_sha}`, "https://github.com").href;
    destinationCommit.textContent = `Commit ${result.fork_commit_sha.slice(0, 7)} in ${result.fork_repo}`;
    const checks = result.check_errors;
    ledgerChecks.textContent = checks === 0
      ? "AGENTS.md recompiled · 0 check errors"
      : `Structure check · ${checks} ${checks === 1 ? "error" : "errors"}`;
    ledgerChecks.className = checks === 0 ? "badge verified" : "badge attention";

    const pushed = result.base_files_pushed;
    ledgerSource.textContent = `${result.base_name} (${result.base_repo}) pushed ${pushed} ${pushed === 1 ? "file" : "files"}.`;
    sourceCommit.href = result.commit_url;
    sourceCommit.textContent = `Upstream commit ${result.base_sha.slice(0, 7)}`;
    sourceCompare.href = result.compare_url;

    renderFiles(appliedFiles, result.applied_files);
    appliedFiles.hidden = result.applied_files.length === 0;
    noAppliedFiles.hidden = !appliedFiles.hidden;
    renderFiles(skippedFiles, result.skipped_local_edits);
    skippedGroup.hidden = result.skipped_local_edits.length === 0;
    ledgerRecords.textContent = `${recordCount(result.skipped_private_count)} · ${result.upstream_records_added} upstream record files added`;

    ledgerNotifications.hidden = result.forks_notified_count === 0;
    ledgerNotifications.textContent = result.other_forks_notified.length
      ? `${notificationCount(result.forks_notified_count)} · ${result.other_forks_notified.join(", ")}`
      : notificationCount(result.forks_notified_count);

    review.hidden = true;
    refreshButton.hidden = true;
    ledger.hidden = false;
    syncButtons();
  }

  function receiveInput({ arguments: args }: { arguments?: unknown }) {
    if (forkRepo || pendingAction || !ledger.hidden) return;
    const input = getUpdateInputSchema.safeParse(args);
    if (input.success) {
      forkRepo = input.data.fork_repo;
      syncButtons();
    }
  }

  function receiveResult({ structuredContent, isError }: Awaited<ReturnType<App["callServerTool"]>>) {
    if (pendingAction || reviewedUpdate || !ledger.hidden) return;
    const result = getUpdateOutputSchema.safeParse(structuredContent);
    if (result.success && !isError && (!forkRepo || result.data.fork_repo.toLowerCase() === forkRepo.toLowerCase())) {
      renderReview(result.data);
    } else {
      showRefresh("Upstream update unavailable", "Couldn’t load the update diff. Run get_update again to review it.");
    }
  }

  function receiveCancellation() {
    if (pendingAction || reviewedUpdate || !ledger.hidden) return;
    showRefresh("Upstream update cancelled", "Review the diff when you’re ready.");
  }

  applyButton.addEventListener("click", async () => {
    if (!reviewedUpdate || reviewedUpdate.up_to_date || pendingAction || !connected) return;
    const update = reviewedUpdate;
    const args: ApplyUpdateInput = {
      fork_repo: update.fork_repo,
      expected_base_sha: update.base_sha,
      expected_fork_sha: update.fork_sha,
    };

    pendingAction = "apply";
    status.textContent = "Approval received. Updating the fork and running Structure check…";
    syncButtons();

    try {
      const response = await app.callServerTool({ name: "apply_update", arguments: args });
      const result = applyUpdateOutputSchema.safeParse(response.structuredContent);
      if (!result.success) throw new Error("Invalid apply_update result");

      const data = result.data;
      switch (data.status) {
        case "applied":
          if (response.isError || data.ledger?.fork_repo !== update.fork_repo || data.ledger.base_sha !== update.base_sha) {
            throw new Error("Ledger does not match approved update");
          }
          renderLedger(data.ledger, data.message);
          break;
        case "stale":
          if (data.update?.fork_repo !== update.fork_repo) throw new Error("Missing refreshed diff");
          renderReview(data.update, `The commits changed. Review the refreshed diff before approving again. ${data.message}`);
          break;
        case "up_to_date":
          if (response.isError) throw new Error("Could not verify that the fork is up to date");
          showRefresh("Company fork up to date", data.message);
          break;
        case "blocked":
          showRefresh("Update blocked", data.message);
          break;
      }
    } catch {
      showRefresh("Update result unavailable", "Couldn’t verify the update result. Refresh the diff before trying again.");
    } finally {
      pendingAction = undefined;
      syncButtons();
      title.focus();
    }
  });

  dismissButton.addEventListener("click", () => {
    if (pendingAction || !reviewedUpdate) return;
    showRefresh("Update deferred", "You can review the update again when you’re ready.", "Review update");
    refreshButton.focus();
  });

  async function refresh() {
    if (!forkRepo || pendingAction || !connected) return;
    const repo = forkRepo;
    pendingAction = "refresh";
    status.textContent = "Loading the latest diff…";
    syncButtons();

    try {
      const response = await app.callServerTool({ name: "get_update", arguments: { fork_repo: repo } });
      const result = getUpdateOutputSchema.safeParse(response.structuredContent);
      if (response.isError || !result.success || result.data.fork_repo.toLowerCase() !== repo.toLowerCase()) {
        throw new Error("Invalid get_update result");
      }
      renderReview(result.data);
    } catch {
      showRefresh("Upstream update unavailable", "Couldn’t refresh the update diff. Try again.");
    } finally {
      pendingAction = undefined;
      syncButtons();
      title.focus();
    }
  }

  refreshButton.addEventListener("click", () => void refresh());
  handleCardLinks(app, linkStatus, root);

  function open(fork: string) {
    forkRepo = fork;
    linkStatus.textContent = "";
    showRefresh("Check for upstream updates", "", "Check again");
    refreshButton.hidden = true;
    title.focus();
    void refresh();
  }

  function connectionReady() {
    connected = true;
    syncButtons();
  }

  function connectionFailed() {
    status.textContent = "Couldn’t connect to ChatGPT.";
  }

  return { receiveInput, receiveResult, receiveCancellation, open, connectionReady, connectionFailed };
}
