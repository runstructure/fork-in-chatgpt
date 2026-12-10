import { installPackOutputSchema, type ForkReceipt } from "../fork/types.ts";

export const GTM_PACK_ID = "gtm-outbound";
export const GTM_PACK_FILE_COUNT = 4;

export function readGtmPackResult(structuredContent: unknown, expectedFork?: string) {
  const parsed = installPackOutputSchema.safeParse(structuredContent);
  if (!parsed.success) return;

  const { receipt } = parsed.data;
  if (!receipt.pack_ids.includes(GTM_PACK_ID) || receipt.playbook_count < GTM_PACK_FILE_COUNT) return;
  if (expectedFork && receipt.fork_repo.toLowerCase() !== expectedFork.toLowerCase()) return;
  return parsed.data;
}

export function formatGtmPackCounts(receipt: ForkReceipt): string {
  const total = receipt.playbook_count;
  const errors = receipt.check_errors;
  const breakdown = total >= GTM_PACK_FILE_COUNT
    ? `${total - GTM_PACK_FILE_COUNT} base + ${GTM_PACK_FILE_COUNT} GTM = `
    : "";
  return `${breakdown}${total} playbook · ${errors} ${errors === 1 ? "error" : "errors"}`;
}
