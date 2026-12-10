import { isAlias, isMap, isScalar, parseDocument, visit } from "yaml";

export type FileBand = "runs" | "identity" | "private" | "generated";

const RUNS_TYPES = new Set(["canon", "mission", "process", "role", "routine", "skill"]);
const ROOT_FRAMEWORK = new Set(["structure.yml", "manifest.yml", "SKILL.md", ".gitignore", "AGENTS.custom.md"]);
const ROOT_GENERATED = new Set(["AGENTS.md", "CLAUDE.md", ".cursorrules"]);
const PART_NAME = "[a-z0-9][a-z0-9_-]*";
const SKILL_PATH = new RegExp(`^skills/${PART_NAME}/SKILL\\.md$`);
const PART_MANIFEST = new RegExp(`^(departments|roles|skills|routines)/(${PART_NAME})/manifest\\.yml$`);
const GENERATED_SKILL = new RegExp(`^\\.agents/skills/${PART_NAME}/SKILL\\.md$`);
const HOOK_PATH = /^\.githooks\/[a-z][a-z0-9-]*$/;
const PRIVATE_SEGMENT = /^(?:records?|private|secrets?|memory)$/i;
const MAX_TEXT_BYTES = 256 * 1024;

export function safeRepoPath(file: string): boolean {
  return file.length <= 1024 && !/[\\:\p{C}\ufffd]/u.test(file) && file.split("/").every(
    (part) => part.length > 0 && part === part.trim() && !part.endsWith(".") && part.toLowerCase() !== ".git",
  );
}

export function isRegularMode(mode: string): boolean {
  return mode === "100644" || mode === "100755";
}

export function isUsableText(text: string): boolean {
  return Buffer.byteLength(text) <= MAX_TEXT_BYTES && !/[\u0000\ufffd]/.test(text);
}

export function isHookPath(file: string): boolean {
  return HOOK_PATH.test(file);
}

export function isGeneratedPath(file: string): boolean {
  return ROOT_GENERATED.has(file) || GENERATED_SKILL.test(file);
}

export function referencesPrivatePath(file: string, text: string, privatePaths: Iterable<string>): boolean {
  const references = (file + "\n" + text).toLowerCase();
  for (const excluded of privatePaths) {
    const path = excluded.toLowerCase();
    const basename = path.slice(path.lastIndexOf("/") + 1);
    if (references.includes(path) || (basename && references.includes(basename))) return true;
  }
  return false;
}

function isFrameworkPath(file: string): boolean {
  return ROOT_FRAMEWORK.has(file) || HOOK_PATH.test(file) || SKILL_PATH.test(file) || PART_MANIFEST.test(file);
}

export function isAlwaysPrivate(file: string): boolean {
  const segments = file.split("/");
  return !safeRepoPath(file) || segments.some((part) => PRIVATE_SEGMENT.test(part)) ||
    (segments.some((part) => part.startsWith(".")) && !isFrameworkPath(file) && !isGeneratedPath(file));
}

export function parseYamlMap(text: string) {
  const document = parseDocument(text, { version: "1.2", schema: "core", strict: true, uniqueKeys: true });
  if (document.errors.length || document.warnings.length || !isMap(document.contents)) {
    throw new Error("Invalid YAML mapping.");
  }
  visit(document, {
    Node(_key, node) {
      if (isAlias(node) || ("anchor" in node && node.anchor) || node.tag) {
        throw new Error("Unsupported YAML node.");
      }
    },
    Pair(_key, pair) {
      if (!isScalar(pair.key) || typeof pair.key.value !== "string" || pair.key.value === "<<") {
        throw new Error("Unsupported YAML key.");
      }
    },
  });
  return document;
}

function frontmatter(text: string): { yaml: string; body: string } | undefined {
  const opening = /^\ufeff?---[ \t]*\r?\n/.exec(text);
  if (!opening) return undefined;
  const tail = text.slice(opening[0].length);
  const closing = /^---[ \t]*(?:\r?\n|$)/m.exec(tail);
  if (!closing) throw new Error("Unclosed frontmatter.");
  return { yaml: tail.slice(0, closing.index), body: tail.slice(closing.index + closing[0].length) };
}

export function prose(text: string): string {
  return frontmatter(text)?.body ?? text;
}

export function classifyFile(file: string, text: string, mode = "100644"): FileBand {
  if (!isRegularMode(mode) || isAlwaysPrivate(file) || !isUsableText(text)) return "private";
  if (isGeneratedPath(file)) return "generated";
  try {
    const framework = isFrameworkPath(file);
    const yaml = file.endsWith(".yml");
    const header = yaml ? { yaml: text } : frontmatter(text);
    if (!header) {
      // A malformed opening delimiter cannot turn a typed framework file into an untyped exception.
      if (/^\ufeff?\s*---(?:[^-]|$)/.test(text)) return "private";
      return framework && !SKILL_PATH.test(file) && file !== "SKILL.md" ? "runs" : "private";
    }
    const metadata = parseYamlMap(header.yaml);
    const type = metadata.get("type");
    const rung = metadata.get("rung");
    if (metadata.has("private") && metadata.get("private") !== false) return "private";
    if (file === "conventions.md" && type === "canon" && rung === "standard") return "runs";
    if (metadata.has("rung") && rung !== "identity" && rung !== "runs") return "private";
    if (type === undefined && !metadata.has("type")) {
      if (!framework || metadata.has("rung")) return "private";
      if (SKILL_PATH.test(file) || file === "SKILL.md") {
        const name = metadata.get("name");
        const description = metadata.get("description");
        return typeof name === "string" && name.trim() && typeof description === "string" && description.trim()
          ? "runs" : "private";
      }
      return "runs";
    }
    const part = PART_MANIFEST.exec(file);
    if (part) {
      return type === part[1].slice(0, -1) && metadata.get("name") === part[2] && rung === undefined ? "runs" : "private";
    }
    if (typeof type !== "string" || !RUNS_TYPES.has(type) || (!framework && !file.endsWith(".md"))) return "private";
    return rung === "identity" ? "identity" : "runs";
  } catch {
    return "private";
  }
}
