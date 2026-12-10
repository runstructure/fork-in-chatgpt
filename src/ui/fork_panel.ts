import { App } from "@modelcontextprotocol/ext-apps";
import "@openai/mcp-extensions/app/styles.css";
import {
  forkAnswerDefaults,
  forkAnswersSchema,
  forkOutputSchema,
  listForkableOutputSchema,
  type ForkOutput,
} from "../fork/types.ts";

const forkTitles = {
  preview: "Fork preview",
  cancelled: "Fork cancelled",
  unavailable: "Fork unavailable",
  forked: "Company forked",
};

const forkTitle = document.querySelector<HTMLHeadingElement>("#fork-title")!;
const forkMessage = document.querySelector<HTMLParagraphElement>("#fork-message")!;
const previewDetails = document.querySelector<HTMLDetailsElement>("#preview-details")!;
const previewForm = document.querySelector<HTMLFormElement>("#preview-form")!;
const previewError = document.querySelector<HTMLParagraphElement>("#preview-error")!;
const previewSummary = document.querySelector<HTMLDivElement>("#preview-summary")!;
const previewOwner = document.querySelector<HTMLParagraphElement>("#preview-owner")!;
const previewAbout = document.querySelector<HTMLParagraphElement>("#preview-about")!;
const listButton = document.querySelector<HTMLButtonElement>("#list-forkable")!;
const catalogStatus = document.querySelector<HTMLParagraphElement>("#catalog-status")!;
const catalogEntries = document.querySelector<HTMLUListElement>("#catalog-entries")!;

const app = new App(
  { name: "Structure Fork Receipt", version: "0.1.0" },
  { availableDisplayModes: ["inline", "fullscreen"] },
);

function renderResult({ status, message }: ForkOutput) {
  forkTitle.textContent = forkTitles[status];
  forkMessage.textContent = message;
  previewDetails.open = false;
  previewDetails.hidden = status !== "cancelled";
  previewSummary.hidden = true;
  previewError.hidden = true;
}

app.ontoolresult = ({ structuredContent }) => {
  const receipt = forkOutputSchema.safeParse(structuredContent);
  if (receipt.success) renderResult(receipt.data);
};

for (const [name, value] of Object.entries(forkAnswerDefaults)) {
  const field = previewForm.elements.namedItem(name);
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    field.defaultValue = value;
  }
}

previewForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const answers = forkAnswersSchema.safeParse(Object.fromEntries(new FormData(previewForm)));
  if (!answers.success) {
    previewError.textContent = "Complete all three fields.";
    previewError.hidden = false;
    return;
  }

  const { client_name, owner_and_voice, about } = answers.data;
  renderResult({
    status: "preview",
    client_name,
    message: `Fork preview for ${client_name}.`,
  });
  previewOwner.textContent = owner_and_voice;
  previewAbout.textContent = about;
  previewSummary.hidden = false;
});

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
