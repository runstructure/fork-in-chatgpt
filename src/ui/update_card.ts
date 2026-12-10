import { App } from "@modelcontextprotocol/ext-apps";
import "@openai/mcp-extensions/app/styles.css";
import "./cards.css";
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

const title = document.querySelector<HTMLHeadingElement>("#update-title")!;
const status = document.querySelector<HTMLParagraphElement>("#update-status")!;
const review = document.querySelector<HTMLElement>("#review")!;
const updateSource = document.querySelector<HTMLParagraphElement>("#update-source")!;
const excludedRecords = document.querySelector<HTMLSpanElement>("#excluded-records")!;
const reviewNotifications = document.querySelector<HTMLSpanElement>("#update-notifications")!;
const reviewFiles = document.querySelector<HTMLDivElement>("#review-files")!;
const reviewRevisions = document.querySelector<HTMLDListElement>("#review-revisions")!;
const reviewBaseSha = document.querySelector<HTMLElement>("#review-base-sha")!;
const reviewForkSha = document.querySelector<HTMLElement>("#review-fork-sha")!;
const reviewActions = document.querySelector<HTMLDivElement>("#review-actions")!;
const applyButton = document.querySelector<HTMLButtonElement>("#apply-update")!;
const applySpinner = document.querySelector<HTMLElement>("#apply-spinner")!;
const applyLabel = document.querySelector<HTMLElement>("#apply-label")!;
const dismissButton = document.querySelector<HTMLButtonElement>("#dismiss-update")!;
const refreshButton = document.querySelector<HTMLButtonElement>("#refresh-update")!;
const ledger = document.querySelector<HTMLElement>("#ledger")!;
const destinationCommit = document.querySelector<HTMLAnchorElement>("#destination-commit")!;
const sourceCommit = document.querySelector<HTMLAnchorElement>("#source-commit")!;
const sourceCompare = document.querySelector<HTMLAnchorElement>("#source-compare")!;
const ledgerSource = document.querySelector<HTMLParagraphElement>("#ledger-source")!;
const ledgerChecks = document.querySelector<HTMLSpanElement>("#ledger-checks")!;
const ledgerRecords = document.querySelector<HTMLParagraphElement>("#ledger-records")!;
const ledgerNotifications = document.querySelector<HTMLParagraphElement>("#ledger-notifications")!;
const appliedFiles = document.querySelector<HTMLUListElement>("#applied-files")!;
const noAppliedFiles = document.querySelector<HTMLParagraphElement>("#no-applied-files")!;
const skippedGroup = document.querySelector<HTMLDivElement>("#skipped-group")!;
const skippedFiles = document.querySelector<HTMLUListElement>("#skipped-files")!;
const linkStatus = document.querySelector<HTMLParagraphElement>("#link-status")!;

const app = new App(
  { name: "Structure Upstream Update", version: "0.1.0" },
  { availableDisplayModes: ["inline", "fullscreen"] },
);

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
  disposition.className = "muted";
  disposition.textContent = skipped
    ? `${changeLabels[file.change]} upstream · ${file.explanation || localEditExplanation}`
    : changeLabels[file.change];
  card.append(path, disposition);

  if (file.diff_lines.length) {
    const patch = document.createElement("pre");
    patch.className = "patch";
    patch.textContent = file.diff_lines.join("\n");
    card.append(patch);
  }
  return card;
}

function renderReview(update: GetUpdateOutput, message = "") {
  forkRepo = update.fork_repo;
  reviewedUpdate = update;
  title.textContent = update.up_to_date ? "Company fork up to date" : "Review upstream update";
  status.textContent = message || (update.up_to_date ? "There are no new operating changes to apply." : "");
  updateSource.textContent = `From ${update.base_name} to ${update.fork_repo}`;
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

app.ontoolinput = ({ arguments: args }) => {
  if (forkRepo || pendingAction || !ledger.hidden) return;
  const input = getUpdateInputSchema.safeParse(args);
  if (input.success) {
    forkRepo = input.data.fork_repo;
    syncButtons();
  }
};

app.ontoolresult = ({ structuredContent, isError }) => {
  if (pendingAction || reviewedUpdate || !ledger.hidden) return;
  const result = getUpdateOutputSchema.safeParse(structuredContent);
  if (result.success && !isError && (!forkRepo || result.data.fork_repo.toLowerCase() === forkRepo.toLowerCase())) {
    renderReview(result.data);
  } else {
    showRefresh("Upstream update unavailable", "Couldn’t load the update diff. Run get_update again to review it.");
  }
};

app.ontoolcancelled = () => {
  if (pendingAction || reviewedUpdate || !ledger.hidden) return;
  showRefresh("Upstream update cancelled", "Review the diff when you’re ready.");
};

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

refreshButton.addEventListener("click", async () => {
  if (!forkRepo || pendingAction || !connected) return;
  const repo = forkRepo;
  pendingAction = "refresh";
  status.textContent = "Loading the latest diff…";
  syncButtons();

  try {
    const response = await app.callServerTool({ name: "get_update", arguments: { fork_repo: repo } });
    const result = getUpdateOutputSchema.safeParse(response.structuredContent);
    if (response.isError || !result.success || result.data.fork_repo !== repo) {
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
});

handleCardLinks(app, linkStatus);
async function connect() {
  try {
    await app.connect();
    connected = true;
    syncButtons();
  } catch {
    status.textContent = "Couldn’t connect to ChatGPT.";
  }
}
void connect();
