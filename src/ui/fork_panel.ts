import { App } from "@modelcontextprotocol/ext-apps";
import "@openai/mcp-extensions/app/styles.css";
import { forkOutputSchema, listForkableOutputSchema } from "../fork/types.ts";

const forkTitles = {
  preview: "Fork preview",
  cancelled: "Fork cancelled",
  unavailable: "Fork unavailable",
  forked: "Company forked",
};

const forkTitle = document.querySelector<HTMLHeadingElement>("#fork-title")!;
const forkMessage = document.querySelector<HTMLParagraphElement>("#fork-message")!;
const listButton = document.querySelector<HTMLButtonElement>("#list-forkable")!;
const catalogStatus = document.querySelector<HTMLParagraphElement>("#catalog-status")!;
const catalogEntries = document.querySelector<HTMLUListElement>("#catalog-entries")!;

const app = new App(
  { name: "Structure Fork Receipt", version: "0.1.0" },
  { availableDisplayModes: ["inline", "fullscreen"] },
);

app.ontoolresult = ({ structuredContent }) => {
  const receipt = forkOutputSchema.safeParse(structuredContent);
  if (!receipt.success) return;

  const { status, message } = receipt.data;
  forkTitle.textContent = forkTitles[status];
  forkMessage.textContent = message;
};

listButton.addEventListener("click", async () => {
  listButton.disabled = true;
  catalogStatus.textContent = "Loading forkable companies…";
  catalogEntries.replaceChildren();

  try {
    const result = await app.callServerTool({ name: "list_forkable", arguments: {} });
    const catalog = listForkableOutputSchema.safeParse(result.structuredContent);
    if (result.isError || !catalog.success) {
      throw new Error("Invalid list_forkable result");
    }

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
    catalogStatus.textContent = count === 1 ? "1 forkable company" : `${count} forkable companies`;
  } catch {
    catalogStatus.textContent = "Couldn’t load forkable companies.";
  } finally {
    listButton.disabled = false;
  }
});

async function connect() {
  try {
    await app.connect();
    listButton.disabled = false;
  } catch {
    catalogStatus.textContent = "Couldn’t connect to ChatGPT.";
  }
}

void connect();
