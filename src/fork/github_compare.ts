import type { ServerConfig } from "../config.ts";
import {
  classifyFile, isAlwaysPrivate, isGeneratedPath, isRegularMode, referencesPrivatePath, type FileBand,
} from "./classify.ts";
import {
  api, checkedSha, trustedBase, readRemoteText, readRemoteTree, sameEntry, type TreeEntry,
} from "./repository.ts";

interface CompareFile {
  filename: string;
  previous_filename?: string;
  status: "added" | "modified" | "removed" | "renamed" | "copied" | "changed";
}

interface ShareableVersion {
  entry: TreeEntry;
  text: string;
}

export interface ShareableChange {
  path: string;
  before?: ShareableVersion;
  after?: ShareableVersion;
}

interface CompareSummary {
  base_files_pushed: number;
  skipped_private_count: number;
  compare_url: string;
  commit_url: string;
}

interface FilteredCompare {
  summary: CompareSummary;
  changes: ShareableChange[];
}

export async function filterBaseChanges(
  config: ServerConfig, input: string, beforeSha: string, baseSha: string,
): Promise<FilteredCompare> {
  const { repo: base } = trustedBase(input);
  checkedSha(beforeSha);
  checkedSha(baseSha);
  const summary: CompareSummary = {
    base_files_pushed: 0,
    skipped_private_count: 0,
    compare_url: `https://github.com/${base}/compare/${beforeSha}...${baseSha}`,
    commit_url: `https://github.com/${base}/commit/${baseSha}`,
  };
  const groups: ShareableChange[][] = [];
  const privatePaths = new Set<string>();
  if (beforeSha === baseSha) return { summary, changes: [] };

  const comparison = await api<{ status: string; merge_base_commit: { sha: string }; files?: CompareFile[] }>(
    config, `/repos/${base}/compare/${beforeSha}...${baseSha}`,
  );
  if (comparison.status !== "ahead" || comparison.merge_base_commit.sha !== beforeSha ||
      !Array.isArray(comparison.files) || comparison.files.length >= 300) {
    throw new Error("Unavailable upstream comparison.");
  }

  const [before, after] = await Promise.all([
    readRemoteTree(config, base, beforeSha),
    readRemoteTree(config, base, baseSha),
  ]);
  const remaining = new Set<string>();
  for (const file of new Set([...before.keys(), ...after.keys()])) {
    const oldEntry = before.get(file);
    const newEntry = after.get(file);
    if (!sameEntry(oldEntry, newEntry)) remaining.add(file);
    if (isAlwaysPrivate(file) || (oldEntry && !isRegularMode(oldEntry.mode)) || (newEntry && !isRegularMode(newEntry.mode))) {
      privatePaths.add(file);
    }
  }
  const blobs = new Map<string, string | null>();
  async function version(file: string, entry: TreeEntry): Promise<{ band: FileBand; text?: string }> {
    if (isAlwaysPrivate(file) || !isRegularMode(entry.mode)) return { band: "private" };
    if (isGeneratedPath(file)) return { band: "generated" };
    if (!blobs.has(entry.sha)) {
      blobs.set(entry.sha, await readRemoteText(config, base, entry));
    }
    const text = blobs.get(entry.sha);
    return text == null ? { band: "private" } : { band: classifyFile(file, text, entry.mode), text };
  }

  for (const file of comparison.files) {
    const current = file.filename;
    const moved = file.status === "renamed" || file.status === "copied";
    const previous = moved ? file.previous_filename : current;
    const added = file.status === "added";
    const removed = file.status === "removed";
    if (!previous || !remaining.delete(current) ||
        (moved && (previous === current || before.has(current))) ||
        (file.status === "renamed" && (!remaining.delete(previous) || after.has(previous))) ||
        (added && before.has(current)) || (removed && after.has(current)) ||
        (!moved && !added && !removed && file.status !== "modified" && file.status !== "changed")) {
      throw new Error("Inconsistent upstream comparison.");
    }

    const oldEntry = added ? undefined : before.get(previous);
    const newEntry = removed ? undefined : after.get(current);
    if ((!added && !oldEntry) || (!removed && !newEntry)) throw new Error("Missing comparison version.");
    if (isAlwaysPrivate(previous) || isAlwaysPrivate(current)) {
      summary.skipped_private_count++;
      if (isAlwaysPrivate(previous)) privatePaths.add(previous);
      if (isAlwaysPrivate(current)) privatePaths.add(current);
      continue;
    }
    const [oldVersion, newVersion] = await Promise.all([
      oldEntry ? version(previous, oldEntry) : undefined,
      newEntry ? version(current, newEntry) : undefined,
    ]);
    if (oldVersion?.band === "private" || newVersion?.band === "private") {
      if (oldVersion?.band === "private") privatePaths.add(previous);
      if (newVersion?.band === "private") privatePaths.add(current);
      summary.skipped_private_count++;
      continue;
    }
    if ((oldVersion && oldVersion.band !== "runs") || (newVersion && newVersion.band !== "runs")) continue;

    const oldFile = oldEntry && oldVersion?.text !== undefined ? { entry: oldEntry, text: oldVersion.text } : undefined;
    const newFile = newEntry && newVersion?.text !== undefined ? { entry: newEntry, text: newVersion.text } : undefined;
    const changes: ShareableChange[] = [];
    if (file.status === "renamed") changes.push({ path: previous, before: oldFile });
    changes.push({ path: current, before: moved ? undefined : oldFile, after: newFile });
    groups.push(changes);
  }
  if (remaining.size) throw new Error("Incomplete upstream comparison.");
  // Check referenced paths even when the file they point to did not change.
  // This avoids leaking the name of a typed record stored outside records/.
  const candidates = new Map<string, TreeEntry>();
  for (const [file, entry] of new Map([...before, ...after])) {
    if (privatePaths.has(file) || isGeneratedPath(file)) continue;
    if (groups.some((group) => group.some((change) =>
      change.path !== file && referencesPrivatePath(
        change.path, (change.before?.text ?? "") + "\n" + (change.after?.text ?? ""), [file],
      ),
    ))) {
      candidates.set(file, entry);
    }
  }
  await Promise.all([...candidates].map(async ([file, entry]) => {
    const old = before.get(file);
    const [next, previous] = await Promise.all([
      version(file, entry),
      old && !sameEntry(old, entry) ? version(file, old) : undefined,
    ]);
    if (next.band === "private" || previous?.band === "private") privatePaths.add(file);
  }));
  summary.base_files_pushed = comparison.files.length;
  const changes = groups.flatMap((group) => {
    if (group.some((file) => referencesPrivatePath(
      file.path, (file.before?.text ?? "") + "\n" + (file.after?.text ?? ""), privatePaths,
    ))) {
      summary.skipped_private_count++;
      return [];
    }
    return group;
  });
  return { summary, changes };
}

export async function getBaseChanges(config: ServerConfig, baseRepo: string, beforeSha: string, baseSha: string) {
  try {
    const { summary, changes } = await filterBaseChanges(config, baseRepo, beforeSha, baseSha);
    return { ...summary, changed_runs_files: changes.map((change) => change.path) };
  } catch {
    throw new Error("Could not inspect the upstream demo change.");
  }
}
