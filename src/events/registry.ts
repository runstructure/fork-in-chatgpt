import crypto from "node:crypto";
import type { McpServer, ServerCapabilities } from "@modelcontextprotocol/server";
import { z } from "zod";
import { SubscriptionStore } from "./store.ts";
import type { EventDefinition, EventDeliveryResult, EventSubscription } from "./types.ts";
import {
  decodeWebhookSecret,
  deliverWebhookEvent,
  validateCallbackUrl,
  verifyCallbackEndpoint,
} from "./webhook.ts";

const EventsListParamsSchema = z
  .object({
    cursor: z.string().optional(),
  })
  .optional();

const EventsSubscribeParamsSchema = z.object({
  name: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()).optional(),
  delivery: z.object({
    mode: z.literal("webhook"),
    url: z.string().url(),
    secret: z.string().min(16),
  }),
  cursor: z.string().nullable().optional(),
  ttlMs: z.number().int().positive().max(30 * 24 * 60 * 60 * 1000).nullable().optional(),
});

const EventsUnsubscribeParamsSchema = z.union([
  z.object({
    name: z.string().min(1),
    arguments: z.record(z.string(), z.unknown()).optional(),
    delivery: z.object({
      mode: z.literal("webhook"),
      url: z.string().url(),
    }),
  }),
  z.object({
    subscriptionId: z.string().min(1),
  }),
]);

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export function deriveSubscriptionId(
  eventName: string,
  args: Record<string, unknown>,
  callbackUrl: string,
): string {
  const hash = crypto
    .createHash("sha256")
    .update(canonicalJson({ eventName, arguments: args, callbackUrl }))
    .digest("hex")
    .slice(0, 24);
  return `sub_${hash}`;
}

export class EventRegistry {
  private readonly definitions = new Map<string, EventDefinition>();
  private readonly verifiedCallbacks = new Map<string, number>();
  readonly store: SubscriptionStore;
  private readonly allowPrivateCallbacks: boolean;

  constructor(dataDir: string, options: { allowPrivateCallbacks?: boolean } = {}) {
    this.store = new SubscriptionStore(dataDir);
    this.allowPrivateCallbacks = Boolean(options.allowPrivateCallbacks);
  }

  registerEvent(definition: EventDefinition): void {
    this.definitions.set(definition.name, definition);
  }

  listDefinitions(): EventDefinition[] {
    return [...this.definitions.values()];
  }

  bindToServer(server: McpServer): void {
    // Advertise MCP Events capability in initialize / server/discover responses.
    server.server.registerCapabilities({
      events: {},
    } as unknown as ServerCapabilities);

    server.server.setRequestHandler(
      "events/list",
      { params: EventsListParamsSchema },
      async () => {
        console.log(`[mcp-events] events/list -> ${this.definitions.size} event(s)`);
        return {
          events: this.listDefinitions().map((def) => ({
            name: def.name,
            description: def.description,
            delivery: def.deliveryModes ?? ["webhook"],
            inputSchema: def.inputSchema,
            payloadSchema: def.payloadSchema,
          })),
        };
      },
    );

    server.server.setRequestHandler(
      "events/subscribe",
      { params: EventsSubscribeParamsSchema },
      async (params) => {
        const def = this.definitions.get(params.name);
        if (!def) {
          throw new Error(`Unknown event "${params.name}".`);
        }

        const secretKey = decodeWebhookSecret(params.delivery.secret);
        if (secretKey.length < 16 || secretKey.length > 64) {
          throw new Error("Invalid webhook signing secret length.");
        }

        const input = params.arguments ?? {};
        const args = def.parseArguments ? def.parseArguments(input) : input;
        await def.validateArguments?.(args);
        await validateCallbackUrl(params.delivery.url, this.allowPrivateCallbacks);

        const id = deriveSubscriptionId(def.name, args, params.delivery.url);

        const cacheKey = `${params.delivery.url}:${crypto
          .createHash("sha256")
          .update(params.delivery.secret)
          .digest("hex")}`;
        const cachedUntil = this.verifiedCallbacks.get(cacheKey) ?? 0;
        if (Date.now() > cachedUntil) {
          await verifyCallbackEndpoint(
            { id, callbackUrl: params.delivery.url, secret: params.delivery.secret },
            { allowPrivateCallbacks: this.allowPrivateCallbacks },
          );
          this.verifiedCallbacks.set(cacheKey, Date.now() + 10 * 60 * 1000);
        }

        const now = Date.now();
        const expiresAt =
          params.ttlMs === null
            ? null
            : new Date(now + (params.ttlMs ?? 7 * 24 * 60 * 60 * 1000)).toISOString();

        const subscription: EventSubscription = {
          id,
          eventName: def.name,
          arguments: args,
          callbackUrl: params.delivery.url,
          secret: params.delivery.secret,
          createdAt: new Date(now).toISOString(),
          expiresAt,
        };

        await this.store.add(subscription);
        console.log(
          `[mcp-events] events/subscribe name=${def.name} id=${id} args=${canonicalJson(args)} refreshBefore=${expiresAt}`,
        );

        return {
          id: subscription.id,
          refreshBefore: subscription.expiresAt,
          cursor: null,
          truncated: false,
        };
      },
    );

    server.server.setRequestHandler(
      "events/unsubscribe",
      { params: EventsUnsubscribeParamsSchema },
      async (params) => {
        let id: string;
        if ("subscriptionId" in params) {
          id = params.subscriptionId;
        } else {
          const input = params.arguments ?? {};
          const parse = this.definitions.get(params.name)?.parseArguments;
          id = deriveSubscriptionId(params.name, parse ? parse(input) : input, params.delivery.url);
        }
        const removed = await this.store.remove(id);
        console.log(`[mcp-events] events/unsubscribe id=${id} removed=${removed}`);
        return {};
      },
    );
  }

  async emit(
    eventName: string,
    data: Record<string, unknown>,
  ): Promise<EventDeliveryResult[]> {
    const def = this.definitions.get(eventName);
    if (!def) return [];

    const subs = await this.store.listByEvent(eventName);
    const matching = subs.filter((sub) => (def.matches ? def.matches(sub.arguments, data) : true));
    if (matching.length === 0) return [];

    const eventId = `evt_${crypto.randomBytes(12).toString("hex")}`;
    return await Promise.all(
      matching.map((sub) =>
        deliverWebhookEvent(sub, eventId, data, {
          allowPrivateCallbacks: this.allowPrivateCallbacks,
        }),
      ),
    );
  }
}
