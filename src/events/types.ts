export interface EventDefinition {
  name: string;
  description: string;
  deliveryModes?: Array<"webhook">;
  inputSchema: Record<string, unknown>;
  payloadSchema: Record<string, unknown>;
  parseArguments?: (args: Record<string, unknown>) => Record<string, unknown>;
  validateArguments?: (args: Record<string, unknown>) => Promise<void>;
  /** Optional predicate to decide if a subscription matches an emitted event's data. */
  matches?: (subscriptionArgs: Record<string, unknown>, data: Record<string, unknown>) => boolean;
}

export interface EventSubscription {
  id: string;
  eventName: string;
  arguments: Record<string, unknown>;
  callbackUrl: string;
  secret: string;
  createdAt: string;
  expiresAt: string | null;
}

export interface EventDeliveryResult {
  subscriptionId: string;
  eventId: string;
  ok: boolean;
  status: number;
  error?: string;
}
