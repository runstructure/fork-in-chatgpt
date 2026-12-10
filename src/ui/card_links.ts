import type { App } from "@modelcontextprotocol/ext-apps";

export function handleCardLinks(app: App, status: HTMLElement, root: HTMLElement | Document = document) {
  root.addEventListener("click", (event) => {
    const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(link instanceof HTMLAnchorElement) || !app.getHostCapabilities()?.openLinks) return;

    event.preventDefault();
    status.textContent = "";
    void app.openLink({ url: link.href }).then(({ isError }) => {
      if (isError) status.textContent = "ChatGPT couldn’t open this link.";
    }).catch(() => {
      status.textContent = "ChatGPT couldn’t open this link.";
    });
  });
}
