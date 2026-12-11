import { mkdir, readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";

const [forkPanelContent, updateCardContent, brand, templateArt, exploreIcons] = await Promise.all([
  readFile("src/ui/fork-panel-content.html", "utf8"),
  readFile("src/ui/update-card-content.html", "utf8"),
  readFile("src/ui/brand.html", "utf8"),
  readFile("src/ui/template-tower.svg", "utf8"),
  readFile("src/ui/explore-icons.svg", "utf8"),
]);

async function bundleApp(entry, name) {
  const { outputFiles } = await build({
    entryPoints: [`src/ui/${entry}.ts`],
    outfile: `dist/ui/${name}.js`,
    bundle: true,
    format: "iife",
    platform: "browser",
    // MCP embeds this UTF-8 HTML in JSON, which would escape ASCII-only JS escapes again.
    charset: "utf8",
    minify: true,
    write: false,
  });

  const script = outputFiles.find((file) => file.path.endsWith(".js"));
  const styles = outputFiles.find((file) => file.path.endsWith(".css"));
  if (outputFiles.length !== 2 || !script || !styles) {
    throw new Error(`Expected a JavaScript bundle and a stylesheet for ${name}.`);
  }

  const template = await readFile(`src/ui/${name}.html`, "utf8");
  const html = template
    .replace("<!-- fork-panel-content -->", () => forkPanelContent)
    .replace("<!-- update-card-content -->", () => updateCardContent)
    .replaceAll("<!-- brand -->", () => brand)
    .replace("<!-- template-art -->", () => templateArt)
    .replace("<!-- explore-icons -->", () => exploreIcons)
    .replace("<!-- app-styles -->", () => `<style>${styles.text}</style>`)
    .replace("<!-- app-script -->", () => `<script>${script.text.replace(/<\/script/gi, "<\\/script")}</script>`);
  await writeFile(`dist/ui/${name}.html`, html);
}

await mkdir("dist/ui", { recursive: true });
await Promise.all([
  bundleApp("explore", "explore"),
  bundleApp("fork_panel", "fork-panel"),
  bundleApp("update_card", "update-card"),
]);
