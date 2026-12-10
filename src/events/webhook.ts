import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import type { EventDeliveryResult, EventSubscription } from "./types.ts";

export function decodeWebhookSecret(secret: string): Buffer {
  const trimmed = secret.trim();
  if (trimmed.startsWith("whsec_")) {
    return Buffer.from(trimmed.slice("whsec_".length), "base64");
  }
  return Buffer.from(trimmed, "utf8");
}

export function signStandardWebhook(
  secret: string,
  webhookId: string,
  timestampSec: number,
  body: string,
): string {
  const key = decodeWebhookSecret(secret);
  const signedContent = `${webhookId}.${timestampSec}.${body}`;
  const sig = crypto.createHmac("sha256", key).update(signedContent).digest("base64");
  return `v1,${sig}`;
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map((n) => Number.parseInt(n, 10));
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    return (
      lower === "::1" ||
      lower === "::" ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      lower.startsWith("fe80:") ||
      lower.startsWith("::ffff:127.") ||
      lower.startsWith("::ffff:10.") ||
      lower.startsWith("::ffff:192.168.")
    );
  }
  return true;
}

export async function validateCallbackUrl(
  rawUrl: string,
  allowPrivateCallbacks = false,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Callback URL is not a valid URL.");
  }

  if (!allowPrivateCallbacks && parsed.protocol !== "https:") {
    throw new Error("Callback URL must use HTTPS.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Callback URL must use HTTP(S).");
  }

  if (!allowPrivateCallbacks) {
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
      throw new Error("Callback URL must not target a private hostname.");
    }
    if (net.isIP(host)) {
      if (isPrivateIp(host)) {
        throw new Error("Callback URL must not target a private IP address.");
      }
    } else {
      const addresses = await dns.lookup(host, { all: true }).catch(() => []);
      if (addresses.length === 0) {
        throw new Error("Callback URL hostname could not be resolved.");
      }
      if (addresses.some((a) => isPrivateIp(a.address))) {
        throw new Error("Callback URL resolves to a private IP address.");
      }
    }
  }

  return parsed;
}

export class CallbackEndpointError extends Error {
  readonly code = -32015;
  readonly data: { reason: string; detail?: string };

  constructor(reason: string, message: string, detail?: string) {
    super(message);
    this.name = "CallbackEndpointError";
    this.data = detail ? { reason, detail } : { reason };
  }
}

export async function verifyCallbackEndpoint(
  subscription: Pick<EventSubscription, "id" | "callbackUrl" | "secret">,
  options: { allowPrivateCallbacks?: boolean } = {},
): Promise<void> {
  await validateCallbackUrl(subscription.callbackUrl, options.allowPrivateCallbacks);

  const challenge = crypto.randomBytes(24).toString("base64url");
  const webhookId = `msg_verification_${crypto.randomBytes(8).toString("hex")}`;
  const timestampSec = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({
    type: "verification",
    challenge,
  });
  const signature = signStandardWebhook(subscription.secret, webhookId, timestampSec, body);

  let res: Response;
  try {
    res = await fetch(subscription.callbackUrl, {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        "webhook-id": webhookId,
        "webhook-timestamp": String(timestampSec),
        "webhook-signature": signature,
        "X-MCP-Subscription-Id": subscription.id,
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "TimeoutError";
    throw new CallbackEndpointError(
      isTimeout ? "timeout" : "network_error",
      `Callback verification failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (!res.ok) {
    throw new CallbackEndpointError(
      "challenge_failed",
      `Callback verification returned HTTP ${res.status}`,
      `status=${res.status}`,
    );
  }

  let parsed: unknown;
  try {
    parsed = await res.json();
  } catch {
    throw new CallbackEndpointError(
      "challenge_failed",
      "Callback verification response was not valid JSON",
    );
  }

  const echoed =
    parsed && typeof parsed === "object" && "challenge" in parsed
      ? (parsed as { challenge?: unknown }).challenge
      : undefined;
  if (typeof echoed !== "string") {
    throw new CallbackEndpointError(
      "challenge_failed",
      "Callback verification response missing challenge string",
    );
  }

  const expectedBuf = Buffer.from(challenge, "utf8");
  const echoedBuf = Buffer.from(echoed, "utf8");
  if (
    expectedBuf.length !== echoedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, echoedBuf)
  ) {
    throw new CallbackEndpointError("challenge_failed", "Callback verification challenge mismatch");
  }
}

export async function deliverWebhookEvent(
  subscription: EventSubscription,
  eventId: string,
  data: Record<string, unknown>,
  options: { allowPrivateCallbacks?: boolean } = {},
): Promise<EventDeliveryResult> {
  const timestampSec = Math.floor(Date.now() / 1000);
  const envelope = {
    eventId,
    name: subscription.eventName,
    timestamp: new Date(timestampSec * 1000).toISOString(),
    data,
    cursor: null,
  };
  const body = JSON.stringify(envelope);
  const signature = signStandardWebhook(subscription.secret, eventId, timestampSec, body);

  try {
    await validateCallbackUrl(subscription.callbackUrl, options.allowPrivateCallbacks);
    const res = await fetch(subscription.callbackUrl, {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        "webhook-id": eventId,
        "webhook-timestamp": String(timestampSec),
        "webhook-signature": signature,
        "X-MCP-Subscription-Id": subscription.id,
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });

    return {
      subscriptionId: subscription.id,
      eventId,
      ok: res.ok,
      status: res.status,
      ...(res.ok ? {} : { error: `HTTP ${res.status}` }),
    };
  } catch (err) {
    return {
      subscriptionId: subscription.id,
      eventId,
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
