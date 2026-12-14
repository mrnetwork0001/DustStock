import { NextResponse } from "next/server";
import { getSolanaRpcUrl } from "@/lib/solana";
import { clientIp, rateLimit } from "@/lib/http";

/**
 * The browser's only door to the Solana network. The wallet connection talks to this
 * route, and this route forwards to the real RPC provider, whose address (and key)
 * stays on the server. Only the few calls a trade needs are let through.
 */
const ALLOWED_METHODS = new Set([
  "sendTransaction",
  "simulateTransaction",
  "getSignatureStatuses",
  "getLatestBlockhash",
  "isBlockhashValid",
  "getBlockHeight",
  "getBalance",
]);

const MAX_BODY_BYTES = 24_000;
const MAX_BATCH = 4;
// Waiting for a trade polls about once a second; a five-coin sweep stays well under this.
const LIMIT_PER_MINUTE = 240;
const UPSTREAM_TIMEOUT_MS = 20_000;

export const maxDuration = 30;

function rpcError(status: number, code: number, message: string, id: unknown = null) {
  return NextResponse.json(
    { jsonrpc: "2.0", error: { code, message }, id },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}

function sameSite(request: Request): boolean {
  const origin = request.headers.get("origin");
  // Browsers always send Origin on a POST from a page. No header means a non-browser caller.
  if (!origin) return false;
  try {
    return new URL(origin).host === new URL(request.url).host ||
      new URL(origin).host === request.headers.get("host");
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  if (!sameSite(request)) {
    return rpcError(403, -32600, "This endpoint only serves the DustStock app.");
  }

  const limit = rateLimit(`rpc:${clientIp(request)}`, LIMIT_PER_MINUTE, 60_000);
  if (!limit.allowed) {
    const res = rpcError(429, -32005, "Too many requests. Please wait a moment.");
    res.headers.set("Retry-After", String(limit.retryAfterSeconds));
    return res;
  }

  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    return rpcError(413, -32600, "Request too large.");
  }

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return rpcError(400, -32700, "Invalid request.");
  }

  const calls = Array.isArray(body) ? body : [body];
  if (calls.length === 0 || calls.length > MAX_BATCH) {
    return rpcError(400, -32600, "Invalid request.");
  }
  for (const call of calls) {
    const method = (call as { method?: unknown } | null)?.method;
    if (typeof method !== "string" || !ALLOWED_METHODS.has(method)) {
      return rpcError(403, -32601, "That request is not available here.", (call as { id?: unknown } | null)?.id ?? null);
    }
  }

  try {
    const upstream = await fetch(getSolanaRpcUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: text,
      cache: "no-store",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    const payload = await upstream.text();
    return new NextResponse(payload, {
      status: upstream.status,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch {
    // Never pass the upstream error through: it can contain the provider's address.
    return rpcError(502, -32000, "The Solana network connection is busy. Please try again.");
  }
}
