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
const cardTemplate = document.querySelector<HTMLTemplateElement>("#company-card")!;
const catalogStatus = document.querySelector<HTMLParagraphElement>("#catalog-status")!;
const forkStatus = document.querySelector<HTMLParagraphElement>("#fork-status")!;

const app = new App(
  { name: "Structure Company Explore", version: "0.1.0" },
  { availableDisplayModes: ["inline", "fullscreen"] },
);
const openaiExtensions = new OpenAIExtensions(app);

let connected = false;
let receivedCatalog = false;
let fallbackTimer: number | undefined;
let sendingFork = false;
let forkButton: HTMLButtonElement | undefined;

function syncForkButton() {
  if (!forkButton) return;
  forkButton.disabled = !connected || sendingFork;
  forkButton.textContent = sendingFork ? "Opening chat…" : "Fork";
}

async function openFork(name: string, repo: string) {
  if (!connected || sendingFork) return;

  const message = openaiExtensions.message;
  if (!message) {
    forkStatus.className = "error";
    forkStatus.textContent = `This host couldn’t open a new chat. Ask ChatGPT to fork ${repo} directly.`;
    return;
  }

  sendingFork = true;
  forkStatus.className = "";
  forkStatus.textContent = "";
  syncForkButton();

  try {
    const result = await message.send({
      role: "user",
      content: [{ type: "text", text: `Fork ${name} from ${repo}. Use the Structure fork tool with base_repo "${repo}" and open the client details form.` }],
      _meta: { "openai/message": { target: "new", send: true } },
    });
    if (result.isError) throw new Error("ChatGPT declined the new chat");
    forkStatus.textContent = "Fork request sent to a new chat.";
  } catch {
    forkStatus.className = "error";
    forkStatus.textContent = "Couldn’t send the fork request. Try Fork again.";
  } finally {
    sendingFork = false;
    syncForkButton();
  }
}

function renderCard(entry: ForkableEntry, repo?: string) {
  const card = cardTemplate.content.firstElementChild!.cloneNode(true) as HTMLElement;
  card.querySelector(".company-availability")!.textContent = repo ? "Yours · Private Base" : "Example · Preview";
  card.querySelector("h2")!.textContent = entry.name;
  card.querySelector(".company-description")!.textContent = entry.description;

  const counts = card.querySelector(".company-counts")!;
  const bands = [
    { label: "playbook", count: entry.playbook_count },
    { label: "identity", count: entry.identity_count },
    { label: "private", count: entry.private_count },
  ];
  for (const { label, count } of bands) {
    if (count === undefined) continue;
    const badge = document.createElement("span");
    badge.className = `badge ${label}`;
    badge.textContent = `${count} ${label}`;
    counts.append(badge);
  }

  if (repo) {
    card.classList.add("featured");
    forkButton = card.querySelector("button")!;
    forkButton.hidden = false;
    forkButton.setAttribute("aria-label", `Fork ${entry.name}`);
    forkButton.addEventListener("click", () => void openFork(entry.name, repo));
  }
  return card;
}

function renderCatalog({ entries }: ExploreOpenOutput) {
  forkButton = undefined;
  const featured = entries.find((entry) => entry.availability === "forkable" && entry.base_repo === DEMO_BASE_REPO);
  const cards = previews.map((preview) => {
    const entry = entries.find((candidate) => candidate.name === preview.name && candidate.availability === "preview");
    return renderCard(entry ?? preview);
  });
  if (featured) cards.unshift(renderCard(featured, featured.base_repo));
  gallery.replaceChildren(...cards);
  catalogStatus.textContent = featured ? "" : "Bright Smile Dental is currently unavailable.";
  syncForkButton();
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
    syncForkButton();
    // Hosts deliver the tool result just after the initialization handshake.
    if (!receivedCatalog) fallbackTimer = window.setTimeout(loadCatalog, 200);
  } catch {
    renderCatalog({ entries: [] });
    catalogStatus.textContent = "Couldn’t connect to ChatGPT.";
  }
}
void connect();
