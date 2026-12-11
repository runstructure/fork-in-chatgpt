import type { App } from "@modelcontextprotocol/ext-apps";
import { packs, type PackId } from "../fork/pack_catalog.ts";
import { installPackInputSchema } from "../fork/types.ts";
import { handleCardLinks } from "./card_links.ts";
import { formatPackCounts, readPackResult } from "./pack_receipt.ts";
import "./explore_pack.css";

function createPackCard(pack: (typeof packs)[number]) {
  const article = document.createElement("article");
  article.className = "explore-pack-card stack";
  article.dataset.packId = pack.id;
  article.innerHTML = `
    <svg class="pack-print" aria-hidden="true" focusable="false"><use href="#print-${pack.id}"/></svg>
    <div class="flow">
      <div class="row explore-pack-title">
        <h3></h3>
        <span class="pack-file-count"></span>
      </div>
      <p class="muted"></p>
    </div>
    <details class="explore-pack-details">
      <summary>Install on a fork</summary>
      <form class="stack explore-pack-form">
        <label class="flow">
          Fork repository
          <input name="fork_repo" placeholder="runstructure/maple-vet" required autocapitalize="none" spellcheck="false">
        </label>
        <button class="action primary" type="submit" disabled></button>
      </form>
    </details>
    <p class="explore-pack-status" role="status"></p>
    <div class="row explore-pack-receipt" hidden>
      <span class="badge"></span>
      <a target="_blank" rel="noopener noreferrer"></a>
    </div>
    <p class="explore-pack-link-status error" role="status"></p>`;

  const title = article.querySelector<HTMLHeadingElement>("h3")!;
  title.id = `explore-pack-${pack.id}`;
  title.textContent = pack.name;
  article.setAttribute("aria-labelledby", title.id);
  article.querySelector(".pack-file-count")!.textContent = `${pack.fileCount} files`;
  article.querySelector(".muted")!.textContent = pack.description;

  const form = article.querySelector<HTMLFormElement>("form")!;
  form.setAttribute("aria-label", `Install ${pack.name} on a fork`);
  const installButton = form.querySelector<HTMLButtonElement>("button")!;
  installButton.textContent = `Install ${pack.name}`;
  const receipt = article.querySelector<HTMLDivElement>(".explore-pack-receipt")!;

  return {
    pack,
    article,
    form,
    installButton,
    receipt,
    searchText: `${pack.name} ${pack.description} ${pack.search}`.toLowerCase(),
    repoField: form.querySelector<HTMLInputElement>("input")!,
    status: article.querySelector<HTMLParagraphElement>(".explore-pack-status")!,
    linkStatus: article.querySelector<HTMLParagraphElement>(".explore-pack-link-status")!,
    counts: receipt.querySelector<HTMLSpanElement>("span")!,
    commit: receipt.querySelector<HTMLAnchorElement>("a")!,
  };
}

export function mountExplorePack(app: App, root: HTMLElement) {
  root.setAttribute("aria-labelledby", "explore-pack-heading");
  root.innerHTML = `
    <h2 id="explore-pack-heading">Optional workflow packs</h2>
    <div class="explore-pack-grid"></div>`;
  const cards = packs.map(createPackCard);
  root.querySelector(".explore-pack-grid")!.append(...cards.map(({ article }) => article));

  let connected = false;
  let installingPack: PackId | undefined;

  function syncInstallButtons() {
    for (const { pack, installButton } of cards) {
      installButton.disabled = !connected || installingPack !== undefined;
      installButton.textContent = installingPack === pack.id ? `Installing ${pack.name}…` : `Install ${pack.name}`;
    }
  }

  for (const { pack, article, form, repoField, status, receipt, counts, commit, linkStatus } of cards) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!connected || installingPack !== undefined) return;

      const input = installPackInputSchema.safeParse({ fork_repo: repoField.value.trim(), pack_id: pack.id });
      receipt.hidden = true;
      linkStatus.textContent = "";
      if (!input.success) {
        status.className = "explore-pack-status error";
        status.textContent = "Enter a Structure fork as owner/repo.";
        repoField.focus();
        return;
      }

      installingPack = pack.id;
      repoField.disabled = true;
      syncInstallButtons();
      status.className = "explore-pack-status muted";
      status.textContent = `Installing on ${input.data.fork_repo} and running Structure check…`;

      try {
        const result = await app.callServerTool({ name: "install_pack", arguments: input.data });
        const installed = result.isError ? undefined : readPackResult(result.structuredContent, input.data.fork_repo, pack.id);
        if (!installed) throw new Error("Couldn’t verify the pack receipt");

        const fork = installed.receipt;
        status.textContent = installed.status === "already_installed" ? `${pack.name} is already installed.` : `${pack.name} installed.`;
        counts.textContent = formatPackCounts(fork);
        counts.className = fork.check_errors === 0 ? "badge verified" : "badge attention";
        commit.href = new URL(`/${fork.fork_repo}/commit/${fork.fork_commit_sha}`, "https://github.com").href;
        commit.textContent = `Commit ${fork.fork_commit_sha.slice(0, 7)} in ${fork.fork_repo}`;
        receipt.hidden = false;
      } catch {
        status.className = "explore-pack-status error";
        status.textContent = `Couldn’t install ${pack.name}. Check access to the repository and its existing files.`;
      } finally {
        installingPack = undefined;
        repoField.disabled = false;
        syncInstallButtons();
      }
    });
    handleCardLinks(app, linkStatus, article);
  }

  return {
    connectionReady() {
      connected = true;
      syncInstallButtons();
    },
    setQuery(query: string) {
      const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
      let hasMatches = false;
      for (const { article, searchText } of cards) {
        const matches = terms.every((term) => searchText.includes(term));
        article.hidden = !matches;
        if (matches) hasMatches = true;
      }
      root.hidden = !hasMatches;
      return hasMatches;
    },
  };
}
