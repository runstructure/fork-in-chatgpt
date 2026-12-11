import { App } from "@modelcontextprotocol/ext-apps";
import { OpenAIExtensions } from "@openai/mcp-extensions/app";
import "@openai/mcp-extensions/app/styles.css";
import "./cards.css";
import "./explore.css";
import { findForkBase } from "../fork/bases.ts";
import {
  exploreOpenOutputSchema,
  genesisOpenOutputSchema,
  listForkableOutputSchema,
  type ExploreOpenOutput,
  type ForkBaseReference,
  type ForkReceipt,
  type ForkableEntry,
} from "../fork/types.ts";
import { mountExplorePack } from "./explore_pack.ts";
import { mountForkPanel } from "./fork_panel_view.ts";
import { templateSamples } from "./template_samples.ts";

const gallery = document.querySelector<HTMLDivElement>("#gallery")!;
const projectGallery = document.querySelector<HTMLDivElement>("#projects-gallery")!;
const projectsSection = document.querySelector<HTMLElement>("#explore-projects")!;
const startersGallery = document.querySelector<HTMLDivElement>("#starters-gallery")!;
const startersSection = document.querySelector<HTMLElement>("#explore-starters")!;
const repositories = document.querySelector<HTMLDivElement>("#recent-repositories")!;
const repositoriesSection = document.querySelector<HTMLElement>("#explore-repositories")!;
const explore = document.querySelector<HTMLElement>("#company-explore")!;
const exploreTitle = document.querySelector<HTMLHeadingElement>("#explore-title")!;
const recommendedSection = document.querySelector<HTMLElement>("#explore-recommendation")!;
const browseTemplates = document.querySelector<HTMLButtonElement>("#browse-templates")!;
const searchContainer = document.querySelector<HTMLElement>(".explore-search")!;
const companiesSection = document.querySelector<HTMLElement>("#explore-companies")!;
const packsSection = document.querySelector<HTMLElement>("#explore-packs")!;
const search = document.querySelector<HTMLInputElement>("#explore-search")!;
const searchStatus = document.querySelector<HTMLParagraphElement>("#search-status")!;
const cardTemplate = document.querySelector<HTMLTemplateElement>("#company-card")!;
const towerPrint = document.querySelector<HTMLTemplateElement>("#tower-print")!;
const catalogStatus = document.querySelector<HTMLParagraphElement>("#gallery-status")!;
const templateDetails = document.querySelector<HTMLElement>("#template-details")!;
const templateTitle = document.querySelector<HTMLHeadingElement>("#template-details-title")!;
const templateExamples = document.querySelector<HTMLDivElement>("#template-examples")!;
const backToCatalog = document.querySelector<HTMLButtonElement>("#back-to-catalog")!;
const useTemplateFromDetails = document.querySelector<HTMLButtonElement>("#use-template-from-details")!;
const forkPanel = document.querySelector<HTMLElement>("#fork-panel")!;
const forkNavigation = document.querySelector<HTMLFieldSetElement>("#fork-navigation")!;
const backToExplore = document.querySelector<HTMLButtonElement>("#back-to-explore")!;
const forkInChat = document.querySelector<HTMLButtonElement>("#fork-in-chat")!;
const forkStatus = document.querySelector<HTMLParagraphElement>("#fork-status")!;

const app = new App(
  { name: "Structure Company Explore", version: "0.1.0" },
  { availableDisplayModes: ["inline", "fullscreen"] },
);
const openaiExtensions = new OpenAIExtensions(app);
const panel = mountForkPanel(app, forkPanel, { showCatalog: false, onReceipt: rememberReceipt });
const pack = mountExplorePack(app, packsSection);

let connected = false;
let receivedCatalog = false;
let fallbackTimer: number | undefined;
let selectedBase: ForkBaseReference | undefined;
let returnFocus: HTMLButtonElement | undefined;
let templateLauncher: HTMLButtonElement | undefined;
let inspectedBase: ForkBaseReference | undefined;
let catalogEntries: ForkableEntry[] = [];
let startKind: ForkBaseReference["kind"] | undefined;
let recommendation: ForkableEntry | undefined;
let browsing = false;
let browseCatalog: ExploreOpenOutput | undefined;
const openedReceipts = new Map<string, ForkReceipt>();

function showForkPanel(button: HTMLButtonElement) {
  returnFocus = button;
  backToExplore.textContent = templateDetails.hidden ? "Back to Explore" : "Back to template";
  forkStatus.textContent = "";
  explore.hidden = true;
  templateDetails.hidden = true;
  forkPanel.hidden = false;
}

function openFork(base: ForkBaseReference, button: HTMLButtonElement) {
  if (!connected || !forkPanel.hidden) return;

  selectedBase = base;
  showForkPanel(button);
  void panel.openDetails(base);
}

backToExplore.addEventListener("click", () => {
  const button = returnFocus;
  returnFocus = undefined;
  selectedBase = undefined;
  forkPanel.hidden = true;
  const toTemplate = button === useTemplateFromDetails;
  templateDetails.hidden = !toTemplate;
  explore.hidden = toTemplate;
  restoreCatalogFocus(button);
});

function restoreCatalogFocus(button?: HTMLButtonElement) {
  (button?.isConnected ? button : searchContainer.hidden ? browseTemplates : search).focus();
}

backToCatalog.addEventListener("click", () => {
  const button = templateLauncher;
  inspectedBase = undefined;
  templateLauncher = undefined;
  templateDetails.hidden = true;
  explore.hidden = false;
  restoreCatalogFocus(button);
});

useTemplateFromDetails.addEventListener("click", () => {
  if (inspectedBase) openFork(inspectedBase, useTemplateFromDetails);
});

forkInChat.addEventListener("click", async () => {
  const message = openaiExtensions.message;
  if (!selectedBase || !message || forkNavigation.disabled) return;
  const { base_name: name, base_repo: repo } = selectedBase;
  forkNavigation.disabled = true;
  forkInChat.textContent = "Sending…";
  forkStatus.className = "";
  forkStatus.textContent = "";

  try {
    const result = await message.send({
      role: "user",
      content: [{ type: "text", text: `Fork ${name} from ${repo}. Use the Structure fork tool with base_repo "${repo}" and open the client details form.` }],
      _meta: { "openai/message": { target: "new", send: true } },
    });
    if (result.isError) throw new Error("ChatGPT declined the new chat");
    forkStatus.textContent = `Open “Fork ${name}” from Recents to continue in chat.`;
  } catch {
    forkStatus.className = "error";
    forkStatus.textContent = "Couldn’t send the request. You can continue here.";
  } finally {
    forkInChat.textContent = "Open in new chat";
    forkNavigation.disabled = false;
  }
});

function queryTerms() {
  return search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function renderRepositories(terms: string[]) {
  const rows = [...openedReceipts.values()].reverse().flatMap((receipt) => {
    const base = findForkBase(receipt.base_repo);
    if (!browsing && startKind && startKind !== base?.kind) return [];
    const text = `${receipt.client_name} ${receipt.fork_repo} ${base?.name ?? ""} ${base?.description ?? ""}`.toLowerCase();
    if (!terms.every((term) => text.includes(term))) return [];

    const card = document.createElement("article");
    card.className = "row recent-repository";
    const info = document.createElement("div");
    info.className = "flow";
    const name = document.createElement("h3");
    name.textContent = receipt.client_name;
    const repo = document.createElement("p");
    repo.className = "mono muted";
    repo.textContent = receipt.fork_repo;
    info.append(name, repo);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "action";
    button.textContent = "Open receipt";
    button.setAttribute("aria-label", `Open ${receipt.client_name} receipt`);
    button.addEventListener("click", () => {
      if (!connected || !forkPanel.hidden) return;
      showForkPanel(button);
      panel.openReceipt(receipt);
    });
    card.append(info, button);
    return [card];
  });
  repositories.replaceChildren(...rows);
  repositoriesSection.hidden = rows.length === 0;
}

function rememberReceipt(receipt: ForkReceipt) {
  const previous = openedReceipts.get(receipt.fork_repo);
  if (previous === receipt) return;
  openedReceipts.delete(receipt.fork_repo);
  openedReceipts.set(receipt.fork_repo, receipt);
  renderRepositories(queryTerms());
}

function renderCounts(counts: HTMLElement, entry: ForkableEntry, explainTransfer: boolean) {
  const forkable = entry.availability === "forkable";
  const bands = [
    { item: "operating file", detail: explainTransfer ? " to copy" : "", count: entry.playbook_count },
    { item: "identity file", detail: explainTransfer ? " to write" : "", count: entry.identity_count },
    { item: "private record", detail: explainTransfer ? " kept at source" : " excluded", count: forkable ? entry.private_count : undefined },
  ];
  counts.replaceChildren();
  for (const { item, detail, count } of bands) {
    if (count === undefined || (!forkable && count === 0)) continue;
    const band = document.createElement("li");
    const value = document.createElement("strong");
    value.textContent = String(count);
    band.append(value, ` ${item}${count === 1 ? "" : "s"}${detail}`);
    counts.append(band);
  }
  counts.hidden = counts.childElementCount === 0 || (forkable && entry.start === "blank");
}

function openTemplateDetails(
  entry: Extract<ForkableEntry, { availability: "forkable" }>,
  base: ForkBaseReference,
  button: HTMLButtonElement,
) {
  const source = findForkBase(base.base_repo);
  if (source?.start !== "template" || source.seedSha !== base.seed_sha) return;

  templateLauncher = button;
  inspectedBase = base;
  templateTitle.textContent = entry.name;
  templateDetails.querySelector("#template-details-kind")!.textContent = entry.kind === "project" ? "Project template" : "Company template";
  templateDetails.querySelector("#template-details-description")!.textContent = entry.description;
  const revision = templateDetails.querySelector<HTMLElement>("#template-details-revision")!;
  revision.textContent = `${entry.seed_tag} · ${entry.seed_sha.slice(0, 7)}`;
  revision.title = entry.seed_sha;
  renderCounts(templateDetails.querySelector("#template-details-counts")!, entry, true);
  useTemplateFromDetails.disabled = !connected;
  useTemplateFromDetails.setAttribute("aria-label", `Use ${entry.name} template`);
  templateExamples.replaceChildren(...templateSamples[source.repo].map((sample, index) => {
    const details = document.createElement("details");
    details.open = index === 0;
    const title = document.createElement("summary");
    const kind = document.createElement("span");
    kind.className = "eyebrow";
    kind.textContent = sample.kind;
    title.append(sample.title, " ", kind);
    const content = document.createElement("div");
    content.className = "flow sample-content";
    const path = document.createElement("p");
    path.className = "mono muted";
    path.textContent = sample.path;
    const summary = document.createElement("p");
    summary.textContent = sample.summary;
    content.append(path, summary);
    details.append(title, content);
    return details;
  }));

  explore.hidden = true;
  templateDetails.hidden = false;
  templateTitle.focus();
}

function renderCard(entry: ForkableEntry, layout: "entry" | "lead" | "recommendation") {
  const lead = layout !== "entry";
  const focused = layout === "recommendation";
  const forkable = entry.availability === "forkable";
  const card = cardTemplate.content.firstElementChild!.cloneNode(true) as HTMLElement;
  const art = card.querySelector<HTMLElement>(".template-art")!;
  if (forkable && entry.start === "blank") {
    card.classList.add("starter-card", `${entry.kind}-ink`);
    art.querySelector("use")!.setAttribute("href", `#print-${entry.kind}`);
  } else if (lead) {
    art.querySelector("svg")!.replaceWith(towerPrint.content.cloneNode(true));
  } else {
    art.remove();
  }
  if (lead && forkable) {
    const revision = card.querySelector<HTMLElement>(".template-revision")!;
    revision.textContent = `${entry.seed_tag} · ${entry.seed_sha.slice(0, 7)}`;
    revision.title = entry.seed_sha;
  }
  const availability = card.querySelector<HTMLElement>(".company-availability")!;
  availability.textContent = "Preview";
  if (forkable) {
    availability.hidden = !focused || entry.start === "blank";
    availability.textContent = entry.kind === "project" ? "Project template" : "Company template";
  }
  card.classList.toggle("lead", lead);
  const heading = card.querySelector("h3")!;
  if (focused) {
    const title = document.createElement("h1");
    title.textContent = entry.name;
    heading.replaceWith(title);
  } else {
    heading.textContent = entry.name;
  }
  card.querySelector(".company-description")!.textContent = entry.description;

  renderCounts(card.querySelector(".company-counts")!, entry, focused);

  if (forkable) {
    const base = {
      base_name: entry.name, base_repo: entry.base_repo, seed_tag: entry.seed_tag, seed_sha: entry.seed_sha,
      kind: entry.kind, start: entry.start,
    };
    const button = card.querySelector<HTMLButtonElement>(".use-template")!;
    card.querySelector<HTMLElement>(".template-actions")!.hidden = false;
    button.classList.add(lead ? "primary" : "text-action");
    button.disabled = !connected;
    if (entry.start === "blank") button.textContent = `Start a ${entry.kind} from scratch`;
    else button.setAttribute("aria-label", `Use ${entry.name} template`);
    button.addEventListener("click", () => openFork(base, button));
    if (entry.start === "template" && findForkBase(entry.base_repo)?.seedSha === entry.seed_sha) {
      const view = card.querySelector<HTMLButtonElement>(".view-template")!;
      view.hidden = false;
      view.setAttribute("aria-label", `View details for ${entry.name}`);
      view.addEventListener("click", () => openTemplateDetails(entry, base, view));
    }
  }
  return card;
}

function renderSearchResults() {
  const focused = recommendation && !browsing ? recommendation : undefined;
  recommendedSection.hidden = !focused;
  recommendedSection.replaceChildren(...(focused ? [renderCard(focused, "recommendation")] : []));
  searchContainer.hidden = Boolean(focused);
  if (focused) {
    for (const section of [startersSection, projectsSection, companiesSection, packsSection, repositoriesSection]) {
      section.hidden = true;
    }
    searchStatus.textContent = "";
    return;
  }

  const query = search.value;
  const showPacks = browsing || startKind !== "project";
  const packMatches = showPacks && pack.setQuery(query);
  if (!showPacks) packsSection.hidden = true;

  const terms = queryTerms();
  const entries = browsing && browseCatalog ? browseCatalog.entries : catalogEntries;
  const visibleEntries = entries.filter(({ name, description }) => {
    const searchable = `${name} ${description}`.toLowerCase();
    return terms.every((term) => searchable.includes(term));
  });
  const starters = visibleEntries.filter((entry) => entry.availability === "forkable" && entry.start === "blank");
  const projects = visibleEntries.filter((entry) => entry.availability === "forkable" && entry.kind === "project" && entry.start === "template");
  const companies = visibleEntries.filter((entry) => entry.availability === "preview" || (entry.kind === "company" && entry.start === "template"));
  const candidates = [...companies, ...projects, ...starters];
  const lead = candidates.find((entry) => entry.availability === "forkable");
  const cardFor = (entry: ForkableEntry) => renderCard(entry, entry === lead ? "lead" : "entry");
  gallery.replaceChildren(...companies.map(cardFor));
  projectGallery.replaceChildren(...projects.map(cardFor));
  startersGallery.replaceChildren(...starters.map(cardFor));
  companiesSection.hidden = companies.length === 0;
  projectsSection.hidden = projects.length === 0;
  startersSection.hidden = starters.length === 0;
  renderRepositories(terms);
  searchStatus.textContent = terms.length && companiesSection.hidden && projectsSection.hidden && startersSection.hidden && repositoriesSection.hidden && !packMatches
    ? "No matches found."
    : "";
}

search.addEventListener("input", renderSearchResults);

function updateExploreHeading() {
  const kind = browsing ? undefined : startKind;
  const focused = recommendation && !browsing;
  exploreTitle.textContent = kind ? `Start a ${kind}` : "Company Explore";
  document.querySelector("#explore-edition")!.textContent = focused ? "Recommendation" : "Playbook library";
  exploreTitle.parentElement!.hidden = Boolean(focused);
  browseTemplates.hidden = !recommendation;
  browseTemplates.textContent = browsing ? "Back to recommendation" : "Browse templates";
}

function renderCatalog({ entries }: ExploreOpenOutput, kind?: ForkBaseReference["kind"], repo?: ForkBaseReference["base_repo"]) {
  startKind = kind;
  recommendation = repo ? entries.find((entry) => entry.availability === "forkable" && entry.base_repo === repo) : undefined;
  browsing = false;
  updateExploreHeading();
  catalogEntries = entries;
  catalogStatus.textContent = entries.some((entry) => entry.availability === "forkable")
    ? ""
    : "No templates are available.";
  renderSearchResults();
}

browseTemplates.addEventListener("click", async () => {
  if (!connected || browseTemplates.disabled) return;
  browseTemplates.disabled = true;
  catalogStatus.textContent = "";
  try {
    if (!browsing && !browseCatalog) {
      catalogStatus.textContent = "Loading templates…";
      browseCatalog = await fetchCatalog();
    }
    browsing = !browsing;
    search.value = "";
    updateExploreHeading();
    renderSearchResults();
    catalogStatus.textContent = "";
  } catch {
    catalogStatus.textContent = "Couldn’t load the templates. Try again.";
  } finally {
    browseTemplates.disabled = false;
    if (browsing) search.focus();
    else browseTemplates.focus();
  }
});

app.ontoolresult = ({ structuredContent, isError }) => {
  if (isError) return;
  const genesis = genesisOpenOutputSchema.safeParse(structuredContent);
  if (genesis.success) {
    receivedCatalog = true;
    window.clearTimeout(fallbackTimer);
    renderCatalog(genesis.data, genesis.data.start_kind, genesis.data.template_repo);
    return;
  }
  const catalog = exploreOpenOutputSchema.safeParse(structuredContent);
  if (!catalog.success) return;
  receivedCatalog = true;
  window.clearTimeout(fallbackTimer);
  renderCatalog(catalog.data);
};

async function fetchCatalog() {
  const result = await app.callServerTool({ name: "list_forkable", arguments: {} });
  const catalog = listForkableOutputSchema.safeParse(result.structuredContent);
  if (result.isError || !catalog.success) throw new Error("Invalid list_forkable result");
  return catalog.data;
}

async function loadCatalog() {
  try {
    const catalog = await fetchCatalog();
    if (!receivedCatalog) renderCatalog(catalog);
  } catch {
    if (!receivedCatalog) {
      renderCatalog({ entries: [] });
      catalogStatus.textContent = "Couldn’t load the templates.";
    }
  }
}

async function connect() {
  try {
    await app.connect();
    connected = true;
    useTemplateFromDetails.disabled = false;
    panel.connectionReady();
    pack.connectionReady();
    forkInChat.hidden = !openaiExtensions.message;
    // Hosts deliver the tool result just after the initialization handshake.
    if (receivedCatalog) renderSearchResults();
    else fallbackTimer = window.setTimeout(loadCatalog, 200);
  } catch {
    renderCatalog({ entries: [] });
    catalogStatus.textContent = "Couldn’t connect to ChatGPT.";
  }
}
void connect();
