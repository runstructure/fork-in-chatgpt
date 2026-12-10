import { packs, type PackId } from "../fork/pack_catalog.ts";
import { installPackOutputSchema, type ForkReceipt } from "../fork/types.ts";

export function readPackResult(structuredContent: unknown, expectedFork?: string, expectedPack?: PackId) {
  const parsed = installPackOutputSchema.safeParse(structuredContent);
  if (!parsed.success) return;

  const { receipt } = parsed.data;
  if (!receipt.pack_ids.length || (expectedPack && !receipt.pack_ids.includes(expectedPack))) return;
  if (expectedFork && receipt.fork_repo.toLowerCase() !== expectedFork.toLowerCase()) return;
  return parsed.data;
}

export function countPackFiles(receipt: ForkReceipt): number {
  return packs.reduce((count, pack) => count + (receipt.pack_ids.includes(pack.id) ? pack.fileCount : 0), 0);
}

export function formatPackCounts(receipt: ForkReceipt): string {
  const additions = countPackFiles(receipt);
  const total = receipt.playbook_count;
  const errors = receipt.check_errors;
  const breakdown = additions > 0 && total >= additions ? `${total - additions} from template + ${additions} from packs = ` : "";
  return `${breakdown}${total} operating files · ${errors} ${errors === 1 ? "error" : "errors"}`;
}
