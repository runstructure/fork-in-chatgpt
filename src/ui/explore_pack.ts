import type { App } from "@modelcontextprotocol/ext-apps";
import { installPackInputSchema } from "../fork/types.ts";
import { handleCardLinks } from "./card_links.ts";
import { formatGtmPackCounts, GTM_PACK_FILE_COUNT, GTM_PACK_ID, readGtmPackResult } from "./gtm_pack.ts";
import "./explore_pack.css";

const packDescription = "Plan outbound campaigns, develop messages, and review outreach before sending.";
const packSearchText = `gtm pack go to market go-to-market marketing ${packDescription}`.toLowerCase();

export function mountExplorePack(app: App, root: HTMLElement) {
  root.setAttribute("aria-labelledby", "explore-pack-heading");
  root.innerHTML = `
    <h2 id="explore-pack-heading">Packs</h2>
    <article class="explore-pack-card stack">
      <div class="flow">
        <div class="row explore-pack-title">
          <h3>GTM Pack</h3>
          <span class="badge">${GTM_PACK_FILE_COUNT} playbook files</span>
        </div>
        <p class="muted">${packDescription}</p>
      </div>
      <details class="explore-pack-details">
        <summary>Install on a fork</summary>
        <form class="stack explore-pack-form">
          <label class="flow">
            Fork repository
            <input name="fork_repo" placeholder="runstructure/maple-vet" required autocapitalize="none" spellcheck="false">
          </label>
          <button class="action primary" type="submit" disabled>Install GTM Pack</button>
        </form>
      </details>
      <p id="explore-pack-status" role="status"></p>
      <div class="row" id="explore-pack-receipt" hidden>
        <span class="badge"></span>
        <a target="_blank" rel="noopener noreferrer"></a>
      </div>
      <p id="explore-pack-link-status" class="error" role="status"></p>
    </article>`;

  const form = root.querySelector<HTMLFormElement>("form")!;
  const repoField = root.querySelector<HTMLInputElement>("input")!;
  const installButton = root.querySelector<HTMLButtonElement>("button")!;
  const status = root.querySelector<HTMLParagraphElement>("#explore-pack-status")!;
  const receiptPanel = root.querySelector<HTMLDivElement>("#explore-pack-receipt")!;
  const counts = receiptPanel.querySelector<HTMLSpanElement>("span")!;
  const commit = receiptPanel.querySelector<HTMLAnchorElement>("a")!;
  const linkStatus = root.querySelector<HTMLParagraphElement>("#explore-pack-link-status")!;
  let connected = false;
  let installing = false;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!connected || installing) return;

    const input = installPackInputSchema.safeParse({ fork_repo: repoField.value.trim(), pack_id: GTM_PACK_ID });
    receiptPanel.hidden = true;
    linkStatus.textContent = "";
    if (!input.success) {
      status.className = "error";
      status.textContent = "Enter a Structure fork as owner/repo.";
      repoField.focus();
      return;
    }

    installing = true;
    repoField.disabled = true;
    installButton.disabled = true;
    installButton.textContent = "Installing GTM Pack…";
    status.className = "muted";
    status.textContent = `Installing on ${input.data.fork_repo} and checking the playbook…`;

    try {
      const result = await app.callServerTool({ name: "install_pack", arguments: input.data });
      const installed = result.isError ? undefined : readGtmPackResult(result.structuredContent, input.data.fork_repo);
      if (!installed) throw new Error("Couldn’t verify the GTM Pack receipt");

      const { receipt } = installed;
      status.textContent = installed.status === "already_installed" ? "GTM Pack is already installed." : "GTM Pack installed.";
      counts.textContent = formatGtmPackCounts(receipt);
      counts.className = receipt.check_errors === 0 ? "badge verified" : "badge attention";
      commit.href = new URL(`/${receipt.fork_repo}/commit/${receipt.fork_commit_sha}`, "https://github.com").href;
      commit.textContent = `Commit ${receipt.fork_commit_sha.slice(0, 7)} in ${receipt.fork_repo}`;
      receiptPanel.hidden = false;
    } catch {
      status.className = "error";
      status.textContent = "Couldn’t install the GTM Pack. Check the fork repository and any existing marketing files.";
    } finally {
      installing = false;
      repoField.disabled = false;
      installButton.disabled = false;
      installButton.textContent = "Install GTM Pack";
    }
  });

  handleCardLinks(app, linkStatus, root);

  return {
    connectionReady() {
      connected = true;
      installButton.disabled = false;
    },
    setQuery(query: string) {
      const matches = query.trim().toLowerCase().split(/\s+/).every((term) => packSearchText.includes(term));
      root.hidden = !matches;
      return matches;
    },
  };
}
