import { parseYamlMap } from "./classify.ts";
import type { ForkAnswers } from "./types.ts";

export const IDENTITY_FILES = [
  "company/mission.md",
  "company/people/owner.md",
  "company/positioning.md",
  "company/values.md",
  "company/voices/company.md",
] as const;

export function resetStructureName(text: string, clientName: string): string {
  const yaml = parseYamlMap(text);
  yaml.set("name", clientName);
  return yaml.toString({ lineWidth: 0 });
}

export function newIdentity(answers: ForkAnswers, date: string): Record<(typeof IDENTITY_FILES)[number], string> {
  const { client_name, owner_and_voice, about } = answers;
  const canon = (title: string, body: string) => [
    "---", "type: canon", "rung: identity", "status: active", "owner: owner", `updated: ${date}`, "---",
    "", `# ${title}`, "", body, "",
  ].join("\n");
  return {
    "company/mission.md": canon("Mission", about),
    "company/people/owner.md": canon("Practice Owner", owner_and_voice),
    "company/positioning.md": canon("Positioning", `${client_name}\n\n${about}`),
    "company/values.md": canon("Values", "Record the principles that guide decisions at this company."),
    "company/voices/company.md": canon("Company Voice", owner_and_voice),
  };
}

export function mentionsOriginal(text: string): boolean {
  return /\b(?:bright[\s_-]+smile|priya[\s_-]+nair)\b/i.test(text);
}
