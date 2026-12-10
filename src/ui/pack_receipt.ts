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

export function formatPackCounts(receipt: ForkReceipt): string {
  const installed = packs.filter(({ id }) => receipt.pack_ids.includes(id));
  const additions = installed.reduce((count, pack) => count + pack.fileCount, 0);
  const total = receipt.playbook_count;
  const errors = receipt.check_errors;
  const additionLabel = installed.length === 1 && installed[0].id === "gtm-outbound" ? "GTM" : "from packs";
  const breakdown = additions > 0 && total >= additions ? `${total - additions} base + ${additions} ${additionLabel} = ` : "";
  return `${breakdown}${total} playbook · ${errors} ${errors === 1 ? "error" : "errors"}`;
}
