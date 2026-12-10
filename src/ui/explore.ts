import { App } from "@modelcontextprotocol/ext-apps";
import { OpenAIExtensions } from "@openai/mcp-extensions/app";
import "@openai/mcp-extensions/app/styles.css";
import "./cards.css";
import "./explore.css";
import {
  exploreOpenOutputSchema,
  listForkableOutputSchema,
  type ExploreOpenOutput,
  type ForkBaseReference,
  type ForkableEntry,
} from "../fork/types.ts";
import { mountExplorePack } from "./explore_pack.ts";
import { mountForkPanel } from "./fork_panel_view.ts";

const gallery = document.querySelector<HTMLDivElement>("#gallery")!;
const explore = document.querySelector<HTMLElement>("#company-explore")!;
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
const panel = mountForkPanel(app, forkPanel, { showCatalog: false });
const pack = mountExplorePack(app, packsSection);

let connected = false;
let receivedCatalog = false;
let fallbackTimer: number | undefined;
let selection: { base: ForkBaseReference; button: HTMLButtonElement } | undefined;
let catalogEntries: ForkableEntry[] = [];

function openFork(base: ForkBaseReference, button: HTMLButtonElement) {
  if (!connected || !forkPanel.hidden) return;

  selection = { base, button };
  forkStatus.textContent = "";
  explore.hidden = true;
  forkPanel.hidden = false;
  void panel.openDetails(base);
}

backToExplore.addEventListener("click", () => {
  const button = selection?.button;
  selection = undefined;
  forkPanel.hidden = true;
  explore.hidden = false;
  (button?.isConnected ? button : search).focus();
});

forkInChat.addEventListener("click", async () => {
  const message = openaiExtensions.message;
  if (!selection || !message || forkNavigation.disabled) return;
  const { base_name: name, base_repo: repo } = selection.base;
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

function renderCard(entry: ForkableEntry) {
  const forkable = entry.availability === "forkable";
  const card = cardTemplate.content.firstElementChild!.cloneNode(true) as HTMLElement;
  card.querySelector(".company-availability")!.textContent = forkable ? "Forkable" : "Preview";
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
  counts.hidden = counts.childElementCount === 0;

  if (forkable) {
    const base = { base_name: entry.name, base_repo: entry.base_repo, seed_tag: entry.seed_tag, seed_sha: entry.seed_sha };
    card.classList.add("featured");
    const button = card.querySelector("button")!;
    button.hidden = false;
    button.disabled = !connected;
    button.setAttribute("aria-label", `Use ${entry.name} template`);
    button.addEventListener("click", () => openFork(base, button));
  }
  return card;
}

function renderSearchResults() {
  const query = search.value;
  const packMatches = pack.setQuery(query);

  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visibleEntries = catalogEntries.filter(({ name, description }) => {
    const searchable = `${name} ${description}`.toLowerCase();
    return terms.every((term) => searchable.includes(term));
  });
  gallery.replaceChildren(...visibleEntries.map(renderCard));
  companiesSection.hidden = visibleEntries.length === 0;
  searchStatus.textContent = terms.length && companiesSection.hidden && !packMatches
    ? "No templates or packs match your search."
    : "";
}

search.addEventListener("input", renderSearchResults);

function renderCatalog({ entries }: ExploreOpenOutput) {
  catalogEntries = entries;
  catalogStatus.textContent = entries.some((entry) => entry.availability === "forkable")
    ? ""
    : "No forkable company templates are available.";
  renderSearchResults();
}

app.ontoolresult = ({ structuredContent, isError }) => {
  const catalog = exploreOpenOutputSchema.safeParse(structuredContent);
  if (isError || !catalog.success) return;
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
