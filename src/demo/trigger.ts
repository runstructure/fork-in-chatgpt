import { z } from "zod";
import type { ServerConfig } from "../config.ts";
import { DEMO_BASE_REPO } from "../fork/bases.ts";
import { githubApi } from "../github.ts";

const [owner, name] = DEMO_BASE_REPO.split("/");
const routinePath = "routines/weekly-client-update.md";
const recordPath = "departments/clients/records/rehearsal-synthetic-update.md";
const routineLine = "Open with the single number that moved most this week.";
const recordText = `---
type: record
status: active
owner: owner
updated: 2026-12-10
---

# Synthetic Rehearsal Record

Fictional demo data. The sample intake was rescheduled for the next available slot.
`;
const commitHeadline = "Rehearse the weekly client update";
const sha = z.string().regex(/^[0-9a-f]{40}$/);
const bodySchema = z.strictObject({ base_repo: z.literal(DEMO_BASE_REPO) });

const readBranch = `
  query DemoBranch($owner: String!, $name: String!, $routine: String!, $record: String!) {
    repository(owner: $owner, name: $name) {
      nameWithOwner
      ref(qualifiedName: "refs/heads/main") {
        target {
          ... on Commit {
            oid
            routine: file(path: $routine) { object { ... on Blob { text isTruncated } } }
            record: file(path: $record) { object { ... on Blob { text isTruncated } } }
            history(first: 1, path: $record) { nodes { oid messageHeadline } }
          }
        }
      }
    }
  }
`;

const writeCommit = `
  mutation DemoCommit($input: CreateCommitOnBranchInput!) {
    createCommitOnBranch(input: $input) { commit { oid } }
  }
`;

type GraphqlResult<T> = {
  data?: T | null;
  errors?: Array<{ type?: string; path?: Array<string | number> }>;
};
type BlobEntry = { object?: { text?: string | null; isTruncated?: boolean } };
type BranchData = {
  repository?: {
    nameWithOwner: string;
    ref?: {
      target?: {
        oid?: string;
        routine?: BlobEntry | null;
        record?: BlobEntry | null;
        history?: { nodes: Array<{ oid: string; messageHeadline: string } | null> };
      };
    };
  };
};

function demoError(status: number, message: string): Error {
  return Object.assign(new Error(message), { status });
}

async function graphql<T>(
  token: string,
  query: string,
  variables: Record<string, unknown>,
): Promise<GraphqlResult<T>> {
  try {
    return await githubApi<GraphqlResult<T>>("/graphql", token, {
      method: "POST",
      redirect: "error",
      body: JSON.stringify({ query, variables }),
    });
  } catch {
    // GitHub errors can include file paths, credentials or other upstream details.
    throw demoError(502, "GitHub could not complete the demo request.");
  }
}

async function loadBranch(token: string) {
  const result = await graphql<BranchData>(token, readBranch, {
    owner, name, routine: routinePath, record: recordPath,
  });
  const repository = result?.data?.repository;
  const head = repository?.ref?.target;
  const errors = result?.errors ?? [];
  // Commit.file returns a partial response with NOT_FOUND for an unused marker path.
  const missingMarker = errors.length === 1 && errors[0].type === "NOT_FOUND" &&
    errors[0].path?.join(".") === "repository.ref.target.record" && head?.record === null;
  if (errors.length && !missingMarker) {
    throw demoError(502, "GitHub could not inspect the demo branch.");
  }
  const headSha = sha.safeParse(head?.oid);
  const routine = head?.routine?.object;
  if (repository?.nameWithOwner !== DEMO_BASE_REPO || !headSha.success || !head ||
      routine?.isTruncated !== false || typeof routine.text !== "string" ||
      !/^---\r?\ntype: routine\r?\n/.test(routine.text)) {
    throw demoError(409, "The demo base is missing its expected routine.");
  }

  const hasUpdate = routine.text.split(/\r?\n/).includes(routineLine);
  if (head.record !== null) {
    const record = head.record?.object;
    const commit = head.history?.nodes[0];
    const commitSha = sha.safeParse(commit?.oid);
    if (!hasUpdate || record?.isTruncated !== false || record.text !== recordText ||
        commit?.messageHeadline !== commitHeadline || !commitSha.success) {
      throw demoError(409, "The demo base has an incomplete or conflicting rehearsal update.");
    }
    return { headSha: headSha.data, routine: routine.text, existingSha: commitSha.data };
  }

  if (hasUpdate) {
    throw demoError(409, "The demo base has an incomplete or conflicting rehearsal update.");
  }
  return { headSha: headSha.data, routine: routine.text, existingSha: null };
}

type DemoTriggerResult = {
  commit_sha: string;
  commit_url: string;
  status: "pushed" | "already_pushed";
};

function receipt(commitSha: string, status: DemoTriggerResult["status"]): DemoTriggerResult {
  return { commit_sha: commitSha, commit_url: `https://github.com/${DEMO_BASE_REPO}/commit/${commitSha}`, status };
}

export async function handleDemoTrigger(config: ServerConfig, body: unknown): Promise<DemoTriggerResult> {
  if (!bodySchema.safeParse(body).success) {
    throw demoError(400, "Choose the allowlisted demo base.");
  }
  const token = config.githubToken;
  if (!token) throw demoError(503, "The demo GitHub connection is unavailable.");

  const current = await loadBranch(token);
  if (current.existingSha) return receipt(current.existingSha, "already_pushed");

  const steps = /^(## Steps)(\r?\n)\2/m;
  if (!steps.test(current.routine)) {
    throw demoError(409, "The demo routine layout has changed.");
  }
  const updatedRoutine = current.routine.replace(steps, (_match, heading, newline) =>
    `${heading}${newline}${newline}${routineLine}${newline}${newline}`);
  const additions = [
    { path: routinePath, contents: Buffer.from(updatedRoutine).toString("base64") },
    { path: recordPath, contents: Buffer.from(recordText).toString("base64") },
  ];

  try {
    const result = await graphql<{ createCommitOnBranch?: { commit?: { oid: string } } }>(
      token, writeCommit, {
        input: {
          branch: { repositoryNameWithOwner: DEMO_BASE_REPO, refName: "refs/heads/main" },
          expectedHeadOid: current.headSha,
          message: { headline: commitHeadline },
          fileChanges: { additions },
        },
      },
    );
    const commit = sha.safeParse(result?.data?.createCommitOnBranch?.commit?.oid);
    if (commit.success && !result?.errors?.length) return receipt(commit.data, "pushed");
  } catch {
    // A concurrent tap or a lost response can leave the expected commit on the branch.
  }

  const latest = await loadBranch(token);
  if (latest.existingSha) return receipt(latest.existingSha, "already_pushed");
  if (latest.headSha !== current.headSha) {
    throw demoError(409, "The demo branch moved. Try the shortcut again.");
  }
  throw demoError(502, "GitHub could not confirm the demo commit. Try the shortcut again.");
}
