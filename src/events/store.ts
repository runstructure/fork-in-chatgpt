import fs from "node:fs/promises";
import path from "node:path";
import type { EventSubscription } from "./types.ts";

export class SubscriptionStore {
  private readonly filePath: string;
  private subscriptions = new Map<string, EventSubscription>();
  private loading?: Promise<void>;
  private writes: Promise<unknown> = Promise.resolve();

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, "event-subscriptions.json");
  }

  load(): Promise<void> {
    return this.loading ??= this.loadFile();
  }

  private async loadFile(): Promise<void> {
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

  private async persist(subscriptions: Map<string, EventSubscription>): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    await fs.writeFile(tmp, JSON.stringify([...subscriptions.values()], null, 2) + "\n", { mode: 0o600 });
    await fs.rename(tmp, this.filePath);
  }

  private update(change: (next: Map<string, EventSubscription>) => boolean): Promise<boolean> {
    const write = this.writes.then(async () => {
      await this.load();
      const next = new Map(this.listAll().map((sub) => [sub.id, sub]));
      if (!change(next)) return false;
      await this.persist(next);
      this.subscriptions = next;
      return true;
    });
    this.writes = write.catch(() => {});
    return write;
  }

  async add(sub: EventSubscription): Promise<void> {
    await this.update((next) => {
      const forkRepo = sub.arguments.fork_repo;
      if (sub.eventName === "base.updated" && typeof forkRepo === "string") {
        for (const [id, existing] of next) {
          if (existing.eventName === sub.eventName && existing.arguments.fork_repo === forkRepo) {
            next.delete(id);
          }
        }
      }
      next.set(sub.id, sub);
      return true;
    });
  }

  remove(id: string): Promise<boolean> {
    return this.update((next) => next.delete(id));
  }

  removeFork(forkRepo: string): Promise<boolean> {
    return this.update((next) => {
      let removed = false;
      for (const [id, sub] of next) {
        if (sub.eventName === "base.updated" && sub.arguments.fork_repo === forkRepo) {
          next.delete(id);
          removed = true;
        }
      }
      return removed;
    });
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
}

function isExpired(sub: EventSubscription): boolean {
  if (!sub.expiresAt) return false;
  const exp = Date.parse(sub.expiresAt);
  return Number.isFinite(exp) && exp <= Date.now();
}
