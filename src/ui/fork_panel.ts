import { App } from "@modelcontextprotocol/ext-apps";
import "@openai/mcp-extensions/app/styles.css";
import { z } from "zod";

const receiptSchema = z.object({
  status: z.enum(["preview", "cancelled", "unavailable"]),
  client_name: z.string().optional(),
  owner_and_voice: z.string().optional(),
  about: z.string().optional(),
  message: z.string().optional(),
});

const catalogSchema = z.object({
  entries: z.array(z.object({
    name: z.string(),
    playbook_count: z.number(),
    identity_count: z.number(),
    private_count: z.number(),
  })),
});

const forkTitles = {
  preview: "Fork preview",
  cancelled: "Fork cancelled",
  unavailable: "Fork unavailable",
};

const forkTitle = document.querySelector<HTMLHeadingElement>("#fork-title")!;
const forkMessage = document.querySelector<HTMLParagraphElement>("#fork-message")!;
const forkDetails = document.querySelector<HTMLDListElement>("#fork-details")!;
const listButton = document.querySelector<HTMLButtonElement>("#list-forkable")!;
const catalogStatus = document.querySelector<HTMLParagraphElement>("#catalog-status")!;
const catalogEntries = document.querySelector<HTMLUListElement>("#catalog-entries")!;

const app = new App({ name: "Structure Fork Receipt", version: "0.1.0" });

app.ontoolresult = ({ structuredContent }) => {
  const receipt = receiptSchema.safeParse(structuredContent);
  if (!receipt.success) return;

  const { status, message, client_name, owner_and_voice, about } = receipt.data;
  forkTitle.textContent = forkTitles[status];
  forkMessage.textContent = message ?? "";
  forkDetails.replaceChildren();

  for (const [label, value] of Object.entries({
    Client: client_name,
    "Owner and voice": owner_and_voice,
    About: about,
  })) {
    if (!value) continue;

    const detail = document.createElement("div");
    const term = document.createElement("dt");
    const description = document.createElement("dd");
    term.textContent = label;
    description.textContent = value;
    detail.append(term, description);
    forkDetails.append(detail);
  }
};

listButton.addEventListener("click", async () => {
  listButton.disabled = true;
  catalogStatus.textContent = "Loading forkable companies…";
  catalogEntries.replaceChildren();

  try {
    const result = await app.callServerTool({ name: "list_forkable", arguments: {} });
    const catalog = catalogSchema.safeParse(result.structuredContent);
    if (result.isError || !catalog.success) {
      throw new Error("Invalid list_forkable result");
    }

    for (const entry of catalog.data.entries) {
      const item = document.createElement("li");
      const name = document.createElement("strong");
      const counts = document.createElement("p");
      name.textContent = entry.name;
      counts.textContent = `${entry.playbook_count} playbook · ${entry.identity_count} identity · ${entry.private_count} private`;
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

app.connect().then(() => {
  listButton.disabled = false;
}).catch(() => {
  catalogStatus.textContent = "Couldn’t connect to ChatGPT.";
});
