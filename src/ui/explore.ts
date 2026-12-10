import { App } from "@modelcontextprotocol/ext-apps";
import { OpenAIExtensions } from "@openai/mcp-extensions/app";
import "@openai/mcp-extensions/app/styles.css";
import "./cards.css";
import "./explore.css";
import { DEMO_BASE_REPO } from "../fork/bases.ts";
import {
  exploreOpenOutputSchema,
  listForkableOutputSchema,
  type ExploreOpenOutput,
  type ForkableEntry,
} from "../fork/types.ts";
import { mountExplorePack } from "./explore_pack.ts";
import { mountForkPanel } from "./fork_panel_view.ts";

const previews: readonly ForkableEntry[] = [
  {
    name: "Sundial",
    description: "Four-department SaaS structure and operating routines.",
    availability: "preview",
    playbook_count: 34,
    identity_count: 6,
  },
  {
    name: "Alder Advisory",
    description: "Boutique consultancy roles, briefs, and review gates.",
    availability: "preview",
    playbook_count: 19,
    identity_count: 4,
  },
];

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
let forkButton: HTMLButtonElement | undefined;
let selection: { name: string; repo: string } | undefined;
let catalogEntries: ForkableEntry[] | undefined;

function syncForkButton() {
  if (!forkButton) return;
  forkButton.disabled = !connected;
}

function openFork(name: string, repo: string) {
  if (!connected || !forkPanel.hidden) return;

  selection = { name, repo };
  forkStatus.textContent = "";
  explore.hidden = true;
  forkPanel.hidden = false;
  void panel.openDetails(repo);
}

backToExplore.addEventListener("click", () => {
  selection = undefined;
  forkPanel.hidden = true;
  explore.hidden = false;
  (forkButton ?? search).focus();
});

forkInChat.addEventListener("click", async () => {
  const message = openaiExtensions.message;
  if (!selection || !message || forkNavigation.disabled) return;
  const { name, repo } = selection;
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
  const repo = entry.availability === "forkable" && entry.base_repo === DEMO_BASE_REPO ? entry.base_repo : undefined;
  const card = cardTemplate.content.firstElementChild!.cloneNode(true) as HTMLElement;
  card.querySelector(".company-availability")!.textContent = repo ? "Forkable" : "Preview";
  card.querySelector("h3")!.textContent = entry.name;
  card.querySelector(".company-description")!.textContent = entry.description;

  const counts = card.querySelector<HTMLElement>(".company-counts")!;
  const bands = [
    { style: "operating", label: "operating files", count: entry.playbook_count },
    { style: "identity", label: "identity files", count: entry.identity_count },
    { style: "private", label: "private records", count: entry.private_count },
  ];
  for (const { style, label, count } of bands) {
    if (count === undefined || (entry.availability === "preview" && count === 0)) continue;
    const badge = document.createElement("span");
    badge.className = `badge ${style}`;
    badge.textContent = `${count} ${label}`;
    counts.append(badge);
  }
  counts.hidden = counts.childElementCount === 0;

  if (repo) {
    card.classList.add("featured");
    forkButton = card.querySelector("button")!;
    forkButton.hidden = false;
    forkButton.setAttribute("aria-label", `Use ${entry.name} template`);
    forkButton.addEventListener("click", () => openFork(entry.name, repo));
  }
  return card;
}

function renderSearchResults() {
  const query = search.value;
  const packMatches = pack.setQuery(query);
  if (!catalogEntries) return;

  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visibleEntries = catalogEntries.filter(({ name, description }) => {
    const searchable = `${name} ${description}`.toLowerCase();
    return terms.every((term) => searchable.includes(term));
  });
  forkButton = undefined;
  gallery.replaceChildren(...visibleEntries.map(renderCard));
  companiesSection.hidden = visibleEntries.length === 0;
  searchStatus.textContent = terms.length && companiesSection.hidden && !packMatches
    ? "No templates or packs match your search."
    : "";
  syncForkButton();
}

search.addEventListener("input", renderSearchResults);

function renderCatalog({ entries }: ExploreOpenOutput) {
  const featured = entries.find((entry) => entry.availability === "forkable" && entry.base_repo === DEMO_BASE_REPO);
  const serverPreviews = entries.filter((entry) => entry.availability === "preview");
  const serverNames = new Set(serverPreviews.map(({ name }) => name.toLowerCase()));
  catalogEntries = [...serverPreviews, ...previews.filter(({ name }) => !serverNames.has(name.toLowerCase()))];
  if (featured) catalogEntries.unshift(featured);
  catalogStatus.textContent = featured ? "" : "Bright Smile Dental is currently unavailable.";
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
    syncForkButton();
    // Hosts deliver the tool result just after the initialization handshake.
    if (!receivedCatalog) fallbackTimer = window.setTimeout(loadCatalog, 200);
  } catch {
    renderCatalog({ entries: [] });
    catalogStatus.textContent = "Couldn’t connect to ChatGPT.";
  }
}
void connect();
