import { App } from "@modelcontextprotocol/ext-apps";
import { z } from "zod";
import "@openai/mcp-extensions/app/styles.css";
import "./cards.css";
import "./fork_panel.css";
import {
  forkAnswerDefaults,
  forkAnswersSchema,
  forkOutputSchema,
  listForkableOutputSchema,
  type ForkOutput,
  type ForkReceipt,
} from "../fork/types.ts";
import { handleCardLinks } from "./card_links.ts";

const forkTitles = {
  preview: "Fork preview",
  cancelled: "Fork cancelled",
  unavailable: "Fork unavailable",
  forked: "Company forked",
};

const confirmationSchema = z.strictObject({
  url: z.url({ protocol: /^https$/ }),
  token: z.string().min(1),
});
const forkToolResultSchema = forkOutputSchema.extend({ confirmation: z.unknown().optional() });
type Confirmation = z.infer<typeof confirmationSchema>;

const forkTitle = document.querySelector<HTMLHeadingElement>("#fork-title")!;
const forkMessage = document.querySelector<HTMLParagraphElement>("#fork-message")!;
const receiptPanel = document.querySelector<HTMLDivElement>("#fork-receipt")!;
const checkStatus = document.querySelector<HTMLSpanElement>("#check-status")!;
const namesStatus = document.querySelector<HTMLSpanElement>("#names-status")!;
const playbookCount = document.querySelector<HTMLElement>("#playbook-count")!;
const identityCount = document.querySelector<HTMLElement>("#identity-count")!;
const privateCount = document.querySelector<HTMLElement>("#private-count")!;
const repoLink = document.querySelector<HTMLAnchorElement>("#fork-repo")!;
const commitLink = document.querySelector<HTMLAnchorElement>("#fork-commit")!;
const linkStatus = document.querySelector<HTMLParagraphElement>("#link-status")!;
const previewDetails = document.querySelector<HTMLDetailsElement>("#preview-details")!;
const formLabel = document.querySelector<HTMLElement>("#form-label")!;
const previewForm = document.querySelector<HTMLFormElement>("#preview-form")!;
const formFields = document.querySelector<HTMLFieldSetElement>("#form-fields")!;
const submitFork = document.querySelector<HTMLButtonElement>("#submit-fork")!;
const previewError = document.querySelector<HTMLParagraphElement>("#preview-error")!;
const previewSummary = document.querySelector<HTMLDivElement>("#preview-summary")!;
const previewOwner = document.querySelector<HTMLParagraphElement>("#preview-owner")!;
const previewAbout = document.querySelector<HTMLParagraphElement>("#preview-about")!;
const catalogPanel = document.querySelector<HTMLElement>("#catalog")!;
const listButton = document.querySelector<HTMLButtonElement>("#list-forkable")!;
const catalogStatus = document.querySelector<HTMLParagraphElement>("#catalog-status")!;
const catalogEntries = document.querySelector<HTMLUListElement>("#catalog-entries")!;

const app = new App(
  { name: "Structure Fork Receipt", version: "0.1.0" },
  { availableDisplayModes: ["inline", "fullscreen"] },
);

let confirmation: Confirmation | undefined;
let submitting = false;

function readConfirmation(value: unknown): Confirmation | undefined {
  const result = confirmationSchema.safeParse(value);
  if (!result.success) return;

  const url = new URL(result.data.url);

  // The server supplies the deployment origin and the iframe CSP allows it.
  const endpoint = new URL("/fork/confirm", url.origin);
  if (url.href !== endpoint.href) return;
  return { url: endpoint.href, token: result.data.token };
}

function renderReceipt(receipt: ForkReceipt) {
  forkTitle.textContent = `${receipt.client_name} forked`;
  playbookCount.textContent = String(receipt.playbook_count);
  identityCount.textContent = String(receipt.identity_count);
  privateCount.textContent = String(receipt.skipped_private_count);
  const errors = receipt.check_errors;
  checkStatus.textContent = `Structure check · ${errors} ${errors === 1 ? "error" : "errors"}`;
  checkStatus.className = errors === 0 ? "badge verified" : "badge attention";
  const flagged = receipt.still_mentions_original.length;
  namesStatus.textContent = flagged === 0
    ? "0 mentions of the original client found"
    : `${flagged} ${flagged === 1 ? "file mentions" : "files mention"} the original client`;
  namesStatus.className = flagged === 0 ? "badge verified" : "badge attention";
  repoLink.href = receipt.fork_url;
  repoLink.textContent = receipt.fork_repo;
  commitLink.href = new URL(`/${receipt.fork_repo}/commit/${receipt.fork_commit_sha}`, "https://github.com").href;
  commitLink.textContent = `Commit ${receipt.fork_commit_sha.slice(0, 7)}`;
}

function renderResult(result: ForkOutput, nextConfirmation?: Confirmation) {
  const { status, message, receipt } = result;
  const completed = status === "forked";
  confirmation = completed ? undefined : nextConfirmation;
  forkTitle.textContent = confirmation ? forkTitles.preview : forkTitles[status];
  forkMessage.textContent = message;
  previewDetails.open = false;
  previewDetails.hidden = completed;
  catalogPanel.hidden = completed;
  previewSummary.hidden = true;
  receiptPanel.hidden = !completed || !receipt;
  previewError.textContent = "";
  formLabel.textContent = confirmation ? "Open client details" : "Open preview form";
  submitFork.textContent = confirmation ? "Create fork" : "Preview fork";
  if (completed && receipt) renderReceipt(receipt);
}

app.ontoolinput = () => {
  if (!previewDetails.hidden || !receiptPanel.hidden) return;
  forkTitle.textContent = "Fork receipt";
  forkMessage.textContent = "Waiting for the fork result…";
};

app.ontoolresult = ({ structuredContent, isError }) => {
  if (submitting || !receiptPanel.hidden) return;

  const parsed = forkToolResultSchema.safeParse(structuredContent);
  if (!parsed.success || (parsed.data.status === "forked" && (isError || !parsed.data.receipt))) {
    renderResult({ status: "unavailable", message: "Couldn’t verify the fork result. Open Fork again to check." });
    return;
  }

  const { confirmation: offered, ...result } = parsed.data;
  const nextConfirmation = readConfirmation(offered);
  renderResult(result, nextConfirmation);
  if (result.status !== "forked" && offered !== undefined && !nextConfirmation) {
    forkMessage.textContent = "The confirmation link is invalid. You can still preview your client details here.";
  }
};

app.ontoolcancelled = () => {
  if (submitting || !receiptPanel.hidden || confirmation) return;
  renderResult({ status: "cancelled", message: "The ChatGPT form closed. You can preview your client details here." });
};

for (const [name, value] of Object.entries(forkAnswerDefaults)) {
  const field = previewForm.elements.namedItem(name);
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    field.defaultValue = value;
  }
}

previewForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submitting || previewDetails.hidden) return;
  const answers = forkAnswersSchema.safeParse(Object.fromEntries(new FormData(previewForm)));
  if (!answers.success) {
    previewError.textContent = "Complete all three fields.";
    return;
  }

  if (!confirmation) {
    const { client_name, owner_and_voice, about } = answers.data;
    renderResult({ status: "preview", client_name, message: `Preview for ${client_name}. No repository was created.` });
    previewOwner.textContent = owner_and_voice;
    previewAbout.textContent = about;
    previewSummary.hidden = false;
    forkTitle.focus();
    return;
  }

  const { url, token } = confirmation;
  submitting = true;
  formFields.disabled = true;
  submitFork.textContent = "Creating…";
  previewError.textContent = "";
  forkTitle.textContent = "Creating fork…";
  forkMessage.textContent = `Creating the repository for ${answers.data.client_name}.`;
  previewSummary.hidden = true;
  catalogPanel.hidden = true;

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      body: JSON.stringify({ token, answers: answers.data }),
    });

    if (response.status === 401 || response.status === 403 || response.status === 410) {
      renderResult({ status: "unavailable", message: "This confirmation is no longer valid. Open Fork again for a fresh form." });
      return;
    }

    if (response.url !== url) throw new Error("Unexpected confirmation response");
    const parsed = forkOutputSchema.safeParse(await response.json());
    if (!parsed.success || (parsed.data.status === "forked" && (!response.ok || !parsed.data.receipt))) {
      throw new Error("Invalid confirmation receipt");
    }

    const result = parsed.data;
    renderResult(result);
    if (result.status !== "forked") {
      previewDetails.open = true;
      previewError.textContent = "Open Fork again to get a fresh confirmation before creating a repository.";
    }
    forkTitle.focus();
  } catch {
    forkTitle.textContent = "Fork result could not be verified";
    forkMessage.textContent = `Check whether a repository was created for ${answers.data.client_name} before trying again.`;
    previewError.textContent = "The confirmation could not be verified. Open Fork again for a fresh form.";
    confirmation = undefined;
    formLabel.textContent = "Open preview form";
    submitFork.textContent = "Preview fork";
  } finally {
    submitting = false;
    formFields.disabled = false;
  }
});

listButton.addEventListener("click", async () => {
  listButton.disabled = true;
  catalogStatus.textContent = "Loading forkable companies…";
  catalogEntries.replaceChildren();
  catalogEntries.hidden = true;

  try {
    const result = await app.callServerTool({ name: "list_forkable", arguments: {} });
    const catalog = listForkableOutputSchema.safeParse(result.structuredContent);
    if (result.isError || !catalog.success) throw new Error("Invalid list_forkable result");

    for (const entry of catalog.data.entries) {
      const item = document.createElement("li");
      const name = document.createElement("strong");
      const counts = document.createElement("p");
      name.textContent = entry.name;
      const bands = [`${entry.playbook_count} playbook`, `${entry.identity_count} identity`];
      if (entry.private_count !== undefined) bands.push(`${entry.private_count} private`);
      counts.textContent = bands.join(" · ");
      item.append(name, counts);
      catalogEntries.append(item);
    }

    const count = catalog.data.entries.length;
    catalogEntries.hidden = count === 0;
    catalogStatus.textContent = count === 1 ? "1 forkable company" : `${count} forkable companies`;
  } catch {
    catalogStatus.textContent = "Couldn’t load forkable companies.";
  } finally {
    listButton.disabled = false;
  }
});

handleCardLinks(app, linkStatus);
void app.connect().then(() => {
  listButton.disabled = false;
}).catch(() => {
  catalogStatus.textContent = "Couldn’t connect to ChatGPT.";
});
