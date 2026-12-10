import fs from "node:fs/promises";
import path from "node:path";
import type { EventSubscription } from "./types.ts";

export class SubscriptionStore {
  private readonly filePath: string;
  private subscriptions = new Map<string, EventSubscription>();
  private loaded = false;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, "event-subscriptions.json");
  }

  async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const raw = await fs.readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as EventSubscription[];
      if (Array.isArray(parsed)) {
        for (const sub of parsed) {
          if (sub && typeof sub.id === "string" && !isExpired(sub)) {
            this.subscriptions.set(sub.id, sub);
          }
        }
      }
    } catch {
      // File does not exist yet — start empty.
    }
  }

  private async persist(): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const active = this.listAll();
    const tmp = `${this.filePath}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(active, null, 2) + "\n", { mode: 0o600 });
    await fs.rename(tmp, this.filePath);
  }

  async add(sub: EventSubscription): Promise<void> {
    await this.load();
    this.subscriptions.set(sub.id, sub);
    await this.persist();
  }

  async remove(id: string): Promise<boolean> {
    await this.load();
    const removed = this.subscriptions.delete(id);
    if (removed) {
      await this.persist();
    }
    return removed;
  }

  listAll(): EventSubscription[] {
    const out: EventSubscription[] = [];
    for (const [id, sub] of this.subscriptions) {
      if (isExpired(sub)) {
        this.subscriptions.delete(id);
      } else {
        out.push(sub);
      }
    }
    return out;
  }

  async listByEvent(eventName: string): Promise<EventSubscription[]> {
    await this.load();
    return this.listAll().filter((s) => s.eventName === eventName);
  }

  async count(): Promise<number> {
    await this.load();
    return this.listAll().length;
  }
}

function isExpired(sub: EventSubscription): boolean {
  if (!sub.expiresAt) return false;
  const exp = Date.parse(sub.expiresAt);
  return Number.isFinite(exp) && exp <= Date.now();
}
