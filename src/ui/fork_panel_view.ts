import type { App } from "@modelcontextprotocol/ext-apps";
import { z } from "zod";
import "./fork_panel.css";
import { DEMO_BASE_REPO } from "../fork/bases.ts";
import { packs, type PackId } from "../fork/pack_catalog.ts";
import {
  FORK_FORM_PRESENTATION,
  forkAnswerDefaults,
  forkAnswersSchema,
  forkOutputSchema,
  listForkableOutputSchema,
  type ForkAnswers,
  type ForkOutput,
  type ForkReceipt,
  type InstallPackInput,
} from "../fork/types.ts";
import { handleCardLinks } from "./card_links.ts";
import { countPackFiles, readPackResult } from "./pack_receipt.ts";
import { mountUpdateCard } from "./update_card_view.ts";

const forkTitles = {
  preview: "Fork preview",
  cancelled: "Fork a company",
  unavailable: "Fork unavailable",
  forked: "Company forked",
};

const confirmationSchema = z.strictObject({
  url: z.url({ protocol: /^https$/ }),
  token: z.string().regex(/^[\w-]{43}$/),
});
type Confirmation = z.infer<typeof confirmationSchema>;

export function mountForkPanel(app: App, root: HTMLElement, { showCatalog = true } = {}) {
  const forkHeader = root.querySelector<HTMLElement>("#fork-header")!;
  const forkTitle = root.querySelector<HTMLHeadingElement>("#fork-title")!;
  const forkMessage = root.querySelector<HTMLParagraphElement>("#fork-message")!;
  const receiptPanel = root.querySelector<HTMLDivElement>("#fork-receipt")!;
  const checkStatus = root.querySelector<HTMLSpanElement>("#check-status")!;
  const namesStatus = root.querySelector<HTMLSpanElement>("#names-status")!;
  const playbookCount = root.querySelector<HTMLElement>("#playbook-count")!;
  const playbookNote = root.querySelector<HTMLElement>("#playbook-note")!;
  const identityCount = root.querySelector<HTMLElement>("#identity-count")!;
  const privateCount = root.querySelector<HTMLElement>("#private-count")!;
  const packPanel = root.querySelector<HTMLElement>("#pack-panel")!;
  const packList = root.querySelector<HTMLElement>("#receipt-pack-options")!;
  const packTemplate = root.querySelector<HTMLTemplateElement>("#receipt-pack-option")!;
  const packStatus = root.querySelector<HTMLParagraphElement>("#pack-status")!;
  const repoLink = root.querySelector<HTMLAnchorElement>("#fork-repo")!;
  const commitLink = root.querySelector<HTMLAnchorElement>("#fork-commit")!;
  const linkStatus = root.querySelector<HTMLParagraphElement>("#link-status")!;
  const checkForUpdates = root.querySelector<HTMLButtonElement>("#check-fork-update")!;
  const updateCard = root.querySelector<HTMLElement>("#update-card")!;
  const backFromUpdate = root.querySelector<HTMLButtonElement>("#back-from-update")!;
  const update = mountUpdateCard(app, updateCard);
  const reviewDetails = root.querySelector<HTMLButtonElement>("#review-client-details")!;
  const previewDetails = root.querySelector<HTMLDetailsElement>("#preview-details")!;
  const formLabel = root.querySelector<HTMLElement>("#form-label")!;
  const previewForm = root.querySelector<HTMLFormElement>("#preview-form")!;
  const submitFork = root.querySelector<HTMLButtonElement>("#submit-fork")!;
  const previewError = root.querySelector<HTMLParagraphElement>("#preview-error")!;
  const previewSummary = root.querySelector<HTMLDivElement>("#preview-summary")!;
  const previewOwner = root.querySelector<HTMLParagraphElement>("#preview-owner")!;
  const previewAbout = root.querySelector<HTMLParagraphElement>("#preview-about")!;
  const confirmDetails = root.querySelector<HTMLDivElement>("#confirm-fork-details")!;
  const editDetails = root.querySelector<HTMLButtonElement>("#edit-fork-details")!;
  const createForkButton = root.querySelector<HTMLButtonElement>("#create-fork")!;
  const catalogPanel = root.querySelector<HTMLElement>("#catalog")!;
  const listButton = root.querySelector<HTMLButtonElement>("#list-forkable")!;
  const catalogStatus = root.querySelector<HTMLParagraphElement>("#catalog-status")!;
  const catalogEntries = root.querySelector<HTMLUListElement>("#catalog-entries")!;

  const navigation = root.querySelector<HTMLFieldSetElement>("#fork-navigation");

  let connected = false;
  let confirmation: Confirmation | undefined;
  let stagedAnswers: ForkAnswers | undefined;
  let openingDetails = false;
  let submitting = false;
  let currentReceipt: ForkReceipt | undefined;
  let installingPack: PackId | undefined;

  const packOptions = packs.map((pack) => {
    const row = packTemplate.content.firstElementChild!.cloneNode(true) as HTMLElement;
    const button = row.querySelector<HTMLButtonElement>("button")!;
    const installedStatus = row.querySelector<HTMLSpanElement>("span")!;
    row.querySelector("h3")!.textContent = pack.name;
    row.querySelector("p")!.textContent = `${pack.description} Adds ${pack.fileCount} files.`;
    button.textContent = `Install ${pack.name}`;
    button.addEventListener("click", () => void installPack(pack));
    packList.append(row);
    return { pack, button, installedStatus };
  });

  function readConfirmation(value: unknown): Confirmation | undefined {
    const result = confirmationSchema.safeParse(value);
    if (!result.success) return;

    const url = new URL(result.data.url);

    // The server supplies the deployment origin and the iframe CSP allows it.
    const endpoint = new URL("/fork/confirm", url.origin);
    if (url.href !== endpoint.href) return;
    return { url: endpoint.href, token: result.data.token };
  }

  function syncPackButtons() {
    checkForUpdates.disabled = !connected || Boolean(installingPack) || !currentReceipt;
    for (const { pack, button, installedStatus } of packOptions) {
      const installed = currentReceipt?.pack_ids.includes(pack.id) ?? false;
      button.hidden = installed;
      button.disabled = !connected || Boolean(installingPack) || currentReceipt?.check_errors !== 0;
      button.textContent = installingPack === pack.id ? `Installing ${pack.name}…` : `Install ${pack.name}`;
      installedStatus.hidden = !installed;
    }
  }

  function renderReceipt(receipt: ForkReceipt) {
    currentReceipt = receipt;
    const packsInstalled = receipt.pack_ids.length > 0;
    forkTitle.textContent = receipt.client_name;
    playbookCount.textContent = String(receipt.playbook_count);
    const packFiles = countPackFiles(receipt);
    playbookNote.textContent = packFiles > 0 && packFiles <= receipt.playbook_count
      ? `${receipt.playbook_count - packFiles} from template + ${packFiles} from packs`
      : "Copied from the template";
    identityCount.textContent = String(receipt.identity_count);
    privateCount.textContent = String(receipt.skipped_private_count);
    const errors = receipt.check_errors;
    const checkErrors = `${errors} ${errors === 1 ? "error" : "errors"}`;
    checkStatus.textContent = `Structure check · ${checkErrors}`;
    checkStatus.className = errors === 0 ? "badge verified" : "badge attention";
    const flagged = receipt.still_mentions_original.length;
    namesStatus.textContent = flagged === 0
      ? "No original client references found"
      : `${flagged} ${flagged === 1 ? "file mentions" : "files mention"} the original client`;
    namesStatus.className = flagged === 0 ? "badge verified" : "badge attention";
    repoLink.href = receipt.fork_url;
    commitLink.href = new URL(`/${receipt.fork_repo}/commit/${receipt.fork_commit_sha}`, "https://github.com").href;
    commitLink.textContent = `View commit ${receipt.fork_commit_sha.slice(0, 7)}`;

    packPanel.hidden = !packsInstalled && errors !== 0;
    packStatus.textContent = "";
    syncPackButtons();
  }

  function renderResult(result: ForkOutput, nextConfirmation?: Confirmation, canReview = result.status === "cancelled") {
    const { status, message, receipt } = result;
    const completed = status === "forked";
    stagedAnswers = undefined;
    confirmation = completed ? undefined : nextConfirmation;
    forkTitle.textContent = confirmation || canReview ? "Fork a company" : forkTitles[status];
    forkMessage.textContent = confirmation && !canReview
      ? "Enter the details for the new client."
      : message;
    previewDetails.open = Boolean(confirmation) && !canReview;
    previewDetails.hidden = completed || canReview;
    reviewDetails.hidden = !canReview;
    catalogPanel.hidden = completed || canReview || !showCatalog;
    previewSummary.hidden = true;
    confirmDetails.hidden = true;
    editDetails.disabled = false;
    createForkButton.textContent = "Create fork";
    receiptPanel.hidden = !completed || !receipt;
    previewError.textContent = "";
    formLabel.textContent = confirmation ? "Open client details" : "Open preview form";
    submitFork.textContent = confirmation ? "Review details" : "Preview fork";
    if (completed && receipt) renderReceipt(receipt);
  }

  function renderPackResult(structuredContent: unknown, isError?: boolean, expectedPack?: PackId): boolean {
    if (isError) return false;
    const result = readPackResult(structuredContent, currentReceipt?.fork_repo, expectedPack);
    if (!result) return false;
    const { receipt, message } = result;
    if (currentReceipt?.pack_ids.some((id) => !receipt.pack_ids.includes(id))) return false;

    renderResult({ status: "forked", message, receipt });
    return true;
  }

  function receiveInput() {
    if (!updateCard.hidden || !previewDetails.hidden || !confirmDetails.hidden || !receiptPanel.hidden) return;
    forkTitle.textContent = "Fork receipt";
    forkMessage.textContent = "Waiting for the fork result…";
  }

  function receiveResult(
    { structuredContent, isError, _meta }: Awaited<ReturnType<App["callServerTool"]>>,
    showForm = false,
  ) {
    if (!updateCard.hidden || submitting || stagedAnswers || renderPackResult(structuredContent, isError) || !receiptPanel.hidden) return;

    const parsed = forkOutputSchema.safeParse(structuredContent);
    if (!parsed.success || (parsed.data.status === "forked" && (isError || !parsed.data.receipt))) {
      renderResult({ status: "unavailable", message: "Couldn’t verify the fork result. Open Fork again to check." });
      return;
    }

    const result = parsed.data;
    const offered = _meta?.forkConfirmation;
    const nextConfirmation = readConfirmation(offered);
    if (nextConfirmation && nextConfirmation.token === confirmation?.token && previewDetails.open) return;
    const formAnswers = forkAnswersSchema.safeParse(_meta?.forkFormAnswers);
    if (result.status === "preview" && !isError && formAnswers.success) {
      for (const [name, value] of Object.entries(formAnswers.data)) {
        const field = previewForm.elements.namedItem(name);
        if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.value = value;
      }
    }
    const canReview = result.status === "cancelled" ||
      (result.status === "preview" && _meta?.reviewClientDetails === true);
    renderResult(result, nextConfirmation, canReview && (showForm !== true || !nextConfirmation));
    if (result.status !== "forked" && offered !== undefined && !nextConfirmation) {
      forkMessage.textContent = "The confirmation link is invalid. You can still preview your client details here.";
    }
  }

  function receiveCancellation() {
    if (!updateCard.hidden || openingDetails || submitting || !receiptPanel.hidden || confirmation) return;
    renderResult({ status: "cancelled", message: "The native form closed. Select Review client details to continue here." });
  }

  async function installPack(pack: typeof packs[number]) {
    const receipt = currentReceipt;
    if (!connected || installingPack || !receipt || receipt.check_errors !== 0 || receipt.pack_ids.includes(pack.id)) return;

    const args: InstallPackInput = { fork_repo: receipt.fork_repo, pack_id: pack.id };
    installingPack = pack.id;
    if (navigation) navigation.disabled = true;
    packStatus.className = "muted";
    packStatus.textContent = `Installing ${pack.name} and running Structure check…`;
    syncPackButtons();

    try {
      const result = await app.callServerTool({ name: "install_pack", arguments: args });
      if (!renderPackResult(result.structuredContent, result.isError, pack.id)) throw new Error("Invalid install_pack result");
    } catch {
      if (!currentReceipt?.pack_ids.includes(pack.id)) {
        packStatus.className = "error";
        packStatus.textContent = `Couldn’t verify the ${pack.name} install. Try again.`;
      }
    } finally {
      installingPack = undefined;
      if (navigation) navigation.disabled = false;
      syncPackButtons();
    }
  }

  checkForUpdates.addEventListener("click", () => {
    if (!currentReceipt || receiptPanel.hidden || checkForUpdates.disabled) return;
    forkHeader.hidden = true;
    receiptPanel.hidden = true;
    if (navigation) navigation.hidden = true;
    updateCard.hidden = false;
    update.open(currentReceipt.fork_repo);
  });

  backFromUpdate.addEventListener("click", () => {
    if (backFromUpdate.disabled || updateCard.hidden) return;
    updateCard.hidden = true;
    forkHeader.hidden = false;
    receiptPanel.hidden = false;
    if (navigation) navigation.hidden = false;
    checkForUpdates.focus();
  });

  for (const [name, value] of Object.entries(forkAnswerDefaults)) {
    const field = previewForm.elements.namedItem(name);
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
      field.defaultValue = value;
    }
  }

  previewForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (submitting || stagedAnswers || previewDetails.hidden || !previewDetails.open) return;
    const answers = forkAnswersSchema.safeParse(Object.fromEntries(new FormData(previewForm)));
    if (!answers.success) {
      previewError.textContent = "Complete all three fields.";
      return;
    }

    const { client_name, owner_and_voice, about } = answers.data;
    if (confirmation) {
      stagedAnswers = answers.data;
      forkTitle.textContent = "Review client details";
      forkMessage.textContent = `Create a private GitHub repository for ${client_name} using the Bright Smile Dental template.`;
      previewDetails.hidden = true;
      confirmDetails.hidden = false;
      catalogPanel.hidden = true;
    } else {
      renderResult({ status: "preview", client_name, message: `Preview for ${client_name}. No repository was created.` });
    }
    previewOwner.textContent = owner_and_voice;
    previewAbout.textContent = about;
    previewSummary.hidden = false;
    forkTitle.focus();
  });

  editDetails.addEventListener("click", () => {
    if (!confirmation || !stagedAnswers || submitting) return;
    showClientDetails(confirmation);
  });

  createForkButton.addEventListener("click", async () => {
    if (!confirmation || !stagedAnswers || submitting || confirmDetails.hidden) return;
    const { url, token } = confirmation;
    const answers = stagedAnswers;
    submitting = true;
    createForkButton.disabled = true;
    editDetails.disabled = true;
    if (navigation) navigation.disabled = true;
    createForkButton.textContent = "Creating…";
    forkTitle.textContent = "Creating fork…";
    forkMessage.textContent = `Submitting the fork request for ${answers.client_name}.`;

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        body: JSON.stringify({ intent: "create-fork", token, answers }),
      });

      if ([401, 403, 409, 410].includes(response.status)) {
        renderResult({ status: "unavailable", message: "This confirmation expired. Select Review client details for a fresh form." }, undefined, true);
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
      forkMessage.textContent = `Retry with the same details to check the result for ${answers.client_name}.`;
      createForkButton.textContent = "Check fork result";
    } finally {
      submitting = false;
      createForkButton.disabled = false;
      if (navigation) navigation.disabled = false;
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

      const forkableEntries = catalog.data.entries.filter((entry) => entry.availability === "forkable");
      for (const entry of forkableEntries) {
        const item = document.createElement("li");
        const name = document.createElement("strong");
        const counts = document.createElement("p");
        name.textContent = entry.name;
        const bands = [`${entry.playbook_count} operating files`, `${entry.identity_count} identity files`];
        if (entry.private_count !== undefined) bands.push(`${entry.private_count} private`);
        counts.textContent = bands.join(" · ");
        item.append(name, counts);
        catalogEntries.append(item);
      }

      const count = forkableEntries.length;
      catalogEntries.hidden = count === 0;
      catalogStatus.textContent = count === 1 ? "1 forkable company" : `${count} forkable companies`;
    } catch {
      catalogStatus.textContent = "Couldn’t load forkable companies.";
    } finally {
      listButton.disabled = false;
    }
  });

  handleCardLinks(app, linkStatus, receiptPanel);

  function showClientDetails(prepared: Confirmation) {
    renderResult({ status: "preview", message: "Review the prefilled client details." }, prepared);
    forkTitle.focus();
  }

  async function openDetails(baseRepo: string) {
    if (!connected || openingDetails || submitting) return;
    previewForm.reset();
    currentReceipt = undefined;
    openingDetails = true;
    reviewDetails.disabled = true;
    if (navigation) navigation.disabled = true;
    renderResult({ status: "preview", message: "Opening the client details…" });
    forkTitle.textContent = "Fork a company";
    previewDetails.hidden = true;
    forkTitle.focus();

    try {
      const result = await app.callServerTool({
        name: "fork",
        arguments: { base_repo: baseRepo },
        _meta: { [FORK_FORM_PRESENTATION]: "in-card" },
      });
      if (result.isError) throw new Error("The fork form could not be opened");
      receiveResult(result, true);
      if (!confirmation && !previewDetails.hidden) previewDetails.open = true;
    } catch {
      renderResult({ status: "cancelled", message: "Couldn’t open the form. Select Review client details to try again." });
    } finally {
      openingDetails = false;
      reviewDetails.disabled = false;
      if (navigation) navigation.disabled = false;
    }
  }

  reviewDetails.addEventListener("click", () => {
    if (confirmation) showClientDetails(confirmation);
    else void openDetails(DEMO_BASE_REPO);
  });

  function connectionReady() {
    connected = true;
    update.connectionReady();
    reviewDetails.disabled = false;
    syncPackButtons();
    listButton.disabled = !showCatalog;
  }

  function connectionFailed() {
    catalogStatus.textContent = "Couldn’t connect to ChatGPT.";
    packStatus.className = "error";
    packStatus.textContent = "Couldn’t connect to ChatGPT to install packs.";
  }

  return { receiveInput, receiveResult, receiveCancellation, openDetails, connectionReady, connectionFailed };
}
