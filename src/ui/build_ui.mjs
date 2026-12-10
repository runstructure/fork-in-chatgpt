import { mkdir, readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints: ["src/ui/fork_panel.ts"],
  outfile: "dist/ui/fork-panel.js",
  bundle: true,
  format: "iife",
  platform: "browser",
  minify: true,
  write: false,
});

const script = outputFiles.find((file) => file.path.endsWith(".js"));
const styles = outputFiles.find((file) => file.path.endsWith(".css"));
if (outputFiles.length !== 2 || !script || !styles) {
  throw new Error("Expected a JavaScript bundle and a stylesheet for the fork panel.");
}

const template = await readFile("src/ui/fork-panel.html", "utf8");
const html = template
  .replace("<!-- app-styles -->", () => `<style>${styles.text}</style>`)
  .replace("<!-- app-script -->", () => `<script>${script.text.replace(/<\/script/gi, "<\\/script")}</script>`);

await mkdir("dist/ui", { recursive: true });
await writeFile("dist/ui/fork-panel.html", html);
