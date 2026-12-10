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

const gallery = document.querySelector<HTMLDivElement>("#gallery")!;
const projectGallery = document.querySelector<HTMLDivElement>("#projects-gallery")!;
const projectsSection = document.querySelector<HTMLElement>("#explore-projects")!;
const startersGallery = document.querySelector<HTMLDivElement>("#starters-gallery")!;
const startersSection = document.querySelector<HTMLElement>("#explore-starters")!;
const repositories = document.querySelector<HTMLDivElement>("#recent-repositories")!;
const repositoriesSection = document.querySelector<HTMLElement>("#explore-repositories")!;
const explore = document.querySelector<HTMLElement>("#company-explore")!;
const exploreTitle = document.querySelector<HTMLHeadingElement>("#explore-title")!;
const exploreIntro = document.querySelector<HTMLParagraphElement>("#explore-intro")!;
const companiesSection = document.querySelector<HTMLElement>("#explore-companies")!;
const packsSection = document.querySelector<HTMLElement>("#explore-packs")!;
const search = document.querySelector<HTMLInputElement>("#explore-search")!;
const searchStatus = document.querySelector<HTMLParagraphElement>("#search-status")!;
const cardTemplate = document.querySelector<HTMLTemplateElement>("#company-card")!;
const catalogStatus = document.querySelector<HTMLParagraphElement>("#gallery-status")!;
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
let catalogEntries: ForkableEntry[] = [];
let startKind: ForkBaseReference["kind"] | undefined;
const openedReceipts = new Map<string, ForkReceipt>();

function showForkPanel(button: HTMLButtonElement) {
  returnFocus = button;
  forkStatus.textContent = "";
  explore.hidden = true;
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
  explore.hidden = false;
  (button?.isConnected ? button : search).focus();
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
    if (startKind && startKind !== base?.kind) return [];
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

function renderCard(entry: ForkableEntry) {
  const forkable = entry.availability === "forkable";
  const card = cardTemplate.content.firstElementChild!.cloneNode(true) as HTMLElement;
  const availability = card.querySelector<HTMLElement>(".company-availability")!;
  availability.textContent = forkable ? "Forkable" : "Preview";
  availability.hidden = forkable && entry.start === "blank";
  card.querySelector("h3")!.textContent = entry.name;
  card.querySelector(".company-description")!.textContent = entry.description;

  const counts = card.querySelector<HTMLElement>(".company-counts")!;
  const bands = [
    { style: "operating", label: "operating files", count: entry.playbook_count },
    { style: "identity", label: "identity files", count: entry.identity_count },
    { style: "private", label: "private files", count: forkable ? entry.private_count : undefined },
  ];
  for (const { style, label, count } of bands) {
    if (count === undefined || (entry.availability === "preview" && count === 0)) continue;
    const badge = document.createElement("span");
    badge.className = `badge ${style}`;
    badge.textContent = `${count} ${label}`;
    counts.append(badge);
  }
  counts.hidden = counts.childElementCount === 0 || (forkable && entry.start === "blank");

  if (forkable) {
    const base = {
      base_name: entry.name, base_repo: entry.base_repo, seed_tag: entry.seed_tag, seed_sha: entry.seed_sha,
      kind: entry.kind, start: entry.start,
    };
    card.classList.add("featured");
    const button = card.querySelector("button")!;
    button.hidden = false;
    button.disabled = !connected;
    if (entry.start === "blank") button.textContent = `Start a ${entry.kind} from scratch`;
    else button.setAttribute("aria-label", `Use ${entry.name} template`);
    button.addEventListener("click", () => openFork(base, button));
  }
  return card;
}

function renderSearchResults() {
  const query = search.value;
  const packMatches = startKind !== "project" && pack.setQuery(query);
  if (startKind === "project") packsSection.hidden = true;

  const terms = queryTerms();
  const visibleEntries = catalogEntries.filter(({ name, description }) => {
    const searchable = `${name} ${description}`.toLowerCase();
    return terms.every((term) => searchable.includes(term));
  });
  const starters = visibleEntries.filter((entry) => entry.availability === "forkable" && entry.start === "blank");
  const projects = visibleEntries.filter((entry) => entry.availability === "forkable" && entry.kind === "project" && entry.start === "template");
  const companies = visibleEntries.filter((entry) => entry.availability === "preview" || (entry.kind === "company" && entry.start === "template"));
  gallery.replaceChildren(...companies.map(renderCard));
  projectGallery.replaceChildren(...projects.map(renderCard));
  startersGallery.replaceChildren(...starters.map(renderCard));
  companiesSection.hidden = companies.length === 0;
  projectsSection.hidden = projects.length === 0;
  startersSection.hidden = starters.length === 0;
  renderRepositories(terms);
  searchStatus.textContent = terms.length && companiesSection.hidden && projectsSection.hidden && startersSection.hidden && repositoriesSection.hidden && !packMatches
    ? "No matches found."
    : "";
}

search.addEventListener("input", renderSearchResults);

function renderCatalog({ entries }: ExploreOpenOutput, kind?: ForkBaseReference["kind"]) {
  startKind = kind;
  exploreTitle.textContent = kind ? `Start a ${kind}` : "Company Explore";
  exploreIntro.textContent = kind
    ? "Start from scratch or use a template. You’ll review the details before creating a private repository."
    : "Start a company or project from scratch or use a template. Private records stay behind.";
  catalogEntries = entries;
  catalogStatus.textContent = entries.some((entry) => entry.availability === "forkable")
    ? ""
    : "No templates are available.";
  renderSearchResults();
}

app.ontoolresult = ({ structuredContent, isError }) => {
  if (isError) return;
  const genesis = genesisOpenOutputSchema.safeParse(structuredContent);
  if (genesis.success) {
    receivedCatalog = true;
    window.clearTimeout(fallbackTimer);
    renderCatalog(genesis.data, genesis.data.start_kind);
    return;
  }
  const catalog = exploreOpenOutputSchema.safeParse(structuredContent);
  if (!catalog.success) return;
  receivedCatalog = true;
  window.clearTimeout(fallbackTimer);
  renderCatalog(catalog.data);
};

async function loadCatalog() {
  try {
    const result = await app.callServerTool({ name: "list_forkable", arguments: {} });
    const catalog = listForkableOutputSchema.safeParse(result.structuredContent);
    if (result.isError || !catalog.success) throw new Error("Invalid list_forkable result");
    if (!receivedCatalog) renderCatalog(catalog.data);
  } catch {
    if (!receivedCatalog) {
      renderCatalog({ entries: [] });
      catalogStatus.textContent = "Couldn’t load forkable companies.";
    }
  }
}

async function connect() {
  try {
    await app.connect();
    connected = true;
    panel.connectionReady();
    pack.connectionReady();
    forkInChat.hidden = !openaiExtensions.message;
    // Hosts deliver the tool result just after the initialization handshake.
    if (!receivedCatalog) fallbackTimer = window.setTimeout(loadCatalog, 200);
  } catch {
    renderCatalog({ entries: [] });
    catalogStatus.textContent = "Couldn’t connect to ChatGPT.";
  }
}
void connect();
