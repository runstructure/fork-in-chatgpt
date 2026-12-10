import type { ForkBase } from "./bases.ts";
import { parseYamlMap } from "./classify.ts";
import type { ForkAnswers } from "./types.ts";

export const IDENTITY_FILES = [
  "company/mission.md",
  "company/people/owner.md",
  "company/positioning.md",
  "company/values.md",
  "company/voices/company.md",
] as const;

export function newProjectIdentity(answers: ForkAnswers, startLinks: readonly (readonly [string, string])[]): Record<string, string> {
  const links = [...startLinks, ["Conventions", "conventions.md"], ["Decisions", "decisions.md"]]
    .map(([label, file]) => `- [${label}](${file})`).join("\n");
  return {
    "README.md": `# ${answers.client_name}\n\n${answers.about}\n\n## Start here\n\n${links}\n`,
    "AGENTS.custom.md": `# Project working agreements\n\n${answers.owner_and_voice}\n`,
  };
}

export function resetStructureName(text: string, clientName: string): string {
  const yaml = parseYamlMap(text);
  yaml.set("name", clientName);
  return yaml.toString({ lineWidth: 0 });
}

export function newIdentity(answers: ForkAnswers, date: string, ownerTitle: string): Record<(typeof IDENTITY_FILES)[number], string> {
  const { client_name, owner_and_voice, about } = answers;
  const canon = (title: string, body: string) => [
    "---", "type: canon", "rung: identity", "status: active", "owner: owner", `updated: ${date}`, "---",
    "", `# ${title}`, "", body, "",
  ].join("\n");
  return {
    "company/mission.md": canon("Mission", about),
    "company/people/owner.md": canon(ownerTitle, owner_and_voice),
    "company/positioning.md": canon("Positioning", `${client_name}\n\n${about}`),
    "company/values.md": canon("Values", "Record the principles that guide decisions at this company."),
    "company/voices/company.md": canon("Company Voice", owner_and_voice),
  };
}

export function originalNamePattern(base: ForkBase): RegExp {
  return new RegExp(`\\b(?:${base.originalNames.join("|").replaceAll(" ", "[\\s_-]+")})\\b`, "i");
}
