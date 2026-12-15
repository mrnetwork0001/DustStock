/**
 * A small client for this app's own Solana Actions ("Blinks"), per the Solana Actions spec
 * (https://github.com/solana-developers/solana-actions, packages/actions-spec/index.d.ts).
 *
 * No React and no wallet code in here: only URL rules, response checks and the three requests
 * (GET the card, POST for a transaction, POST the chained callback). ActionCard.tsx is the UI.
 *
 * Safety rule: every request goes to a same-origin `/api/actions/...` path. Anything else in
 * an `href` is refused, never fetched.
 */

/* ------------------------------------------------------------------ */
/* Spec shapes (the parts our two routes use)                          */
/* ------------------------------------------------------------------ */

/** spec: ActionParameter / TypedActionParameter */
export interface ActionParameter {
  type?: string;
  name: string;
  label?: string;
  required?: boolean;
  pattern?: string;
  patternDescription?: string;
  min?: string | number;
  max?: string | number;
}

/** spec: LinkedAction */
export interface LinkedAction {
  type: string;
  href: string;
  label: string;
  parameters?: ActionParameter[];
}

/** spec: Action<"action"> (ActionGetResponse, NextAction) or CompletedAction */
export interface ActionCardData {
  type: "action" | "completed";
  icon: string;
  title: string;
  description: string;
  label: string;
  disabled?: boolean;
  /** Buttons to show. Always empty for a completed action. */
  actions: LinkedAction[];
  /** spec: Action.error, a non-fatal message to show with the card */
  error?: string;
}

/** spec: NextActionLink */
export type NextLink =
  | { type: "post"; href: string }
  | { type: "inline"; action: ActionCardData };

/** spec: TransactionResponse (the only ActionPostResponse our routes send) */
export interface TransactionResponse {
  type: "transaction";
  transaction: string;
  message?: string;
  next: NextLink | null;
}

export type ActionResult<T> = { ok: true; data: T } | { ok: false; message: string };

const ACTIONS_PREFIX = "/api/actions/";
const MAX_TEXT = 1200;

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.slice(0, MAX_TEXT) : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/* ------------------------------------------------------------------ */
/* URLs                                                                */
/* ------------------------------------------------------------------ */

/**
 * Turns an action `href` into the same-origin path we are allowed to call, or null.
 *
 * - relative hrefs are resolved against `baseUrl` (the action URL they came from)
 * - the result must live under /api/actions/ on `origin` (this site)
 * - `siteOrigins` are other addresses of THIS site (its public URL, when the page is being
 *   viewed on a preview address). An href on one of them is moved onto `origin`: we still
 *   only ever call our own origin.
 */
export function resolveActionUrl(
  href: string,
  baseUrl: string,
  origin: string,
  siteOrigins: readonly string[] = []
): string | null {
  let url: URL;
  try {
    url = new URL(href, new URL(baseUrl, origin));
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (url.origin !== origin && !siteOrigins.includes(url.origin)) return null;
  if (!url.pathname.startsWith(ACTIONS_PREFIX)) return null;
  return `${url.pathname}${url.search}`;
}

/** Replaces each `{name}` in a linked action's href with the URL-encoded value the user typed. */
export function fillHref(href: string, values: Record<string, string>): string {
  return href.replace(/\{([^{}]+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(values, name)
      ? encodeURIComponent(values[name].trim())
      : whole
  );
}

/* ------------------------------------------------------------------ */
/* Parameters                                                          */
/* ------------------------------------------------------------------ */

function toNumber(value: string | number | undefined): number | null {
  if (value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Checks what the user typed against the parameter's own rules (required, number, min, max,
 * pattern). Returns a plain-English problem, or null when it is fine. The server checks again.
 */
export function checkParameter(param: ActionParameter, raw: string): string | null {
  const value = raw.trim();
  if (!value) return param.required ? "Please fill this in first." : null;

  if (param.type === "number") {
    const n = /^\d+(\.\d+)?$/.test(value) ? Number(value) : NaN;
    const min = toNumber(param.min);
    const max = toNumber(param.max);
    const outside = (min !== null && n < min) || (max !== null && n > max);
    if (!Number.isFinite(n) || outside) {
      if (min !== null && max !== null) return `Please enter a number between ${min} and ${max}.`;
      if (min !== null) return `Please enter a number of ${min} or more.`;
      if (max !== null) return `Please enter a number of ${max} or less.`;
      return "Please enter a number.";
    }
    return null;
  }

  if (param.pattern) {
    try {
      if (!new RegExp(param.pattern).test(value)) {
        return param.patternDescription || "That doesn't look right. Please check it.";
      }
    } catch {
      // An unreadable pattern is the server's to enforce.
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Response checks                                                     */
/* ------------------------------------------------------------------ */

function parseParameter(value: unknown): ActionParameter | null {
  if (!isRecord(value)) return null;
  const name = text(value.name);
  if (!name) return null;
  const bound = (v: unknown) => (typeof v === "number" || typeof v === "string" ? v : undefined);
  return {
    name,
    type: typeof value.type === "string" ? value.type : undefined,
    label: text(value.label) ?? undefined,
    required: value.required === true,
    pattern: typeof value.pattern === "string" ? value.pattern : undefined,
    patternDescription: text(value.patternDescription) ?? undefined,
    min: bound(value.min),
    max: bound(value.max),
  };
}

function parseLinkedAction(value: unknown): LinkedAction | null {
  if (!isRecord(value)) return null;
  const href = text(value.href);
  const label = text(value.label);
  // This card signs transactions only: the other spec kinds (message, post, external-link)
  // are not used by our routes and are not shown.
  if (!href || !label || value.type !== "transaction") return null;
  const parameters = Array.isArray(value.parameters)
    ? value.parameters.map(parseParameter).filter((p): p is ActionParameter => p !== null)
    : [];
  return { type: "transaction", href, label, parameters: parameters.length ? parameters : undefined };
}

/**
 * Checks an ActionGetResponse / NextAction. `selfHref` is the URL the card came from: per the
 * spec, an action without `links.actions` has one button (its `label`) that POSTs to itself.
 */
export function parseAction(data: unknown, selfHref: string): ActionCardData | null {
  if (!isRecord(data)) return null;
  const type = data.type === "completed" ? "completed" : data.type === "action" ? "action" : null;
  const title = text(data.title);
  const description = typeof data.description === "string" ? data.description.slice(0, MAX_TEXT * 2) : null;
  const label = text(data.label) ?? "";
  if (!type || !title || description === null) return null;

  let actions: LinkedAction[] = [];
  if (type === "action") {
    const linked = isRecord(data.links) && Array.isArray(data.links.actions) ? data.links.actions : null;
    actions = linked
      ? linked.map(parseLinkedAction).filter((a): a is LinkedAction => a !== null)
      : label
        ? [{ type: "transaction", href: selfHref, label }]
        : [];
  }

  return {
    type,
    icon: text(data.icon) ?? "",
    title,
    description,
    label,
    disabled: data.disabled === true,
    actions,
    error: isRecord(data.error) ? (text(data.error.message) ?? undefined) : undefined,
  };
}

/** Checks a TransactionResponse, including `links.next` (post or inline). */
export function parseTransactionResponse(data: unknown, selfHref: string): TransactionResponse | null {
  if (!isRecord(data) || data.type !== "transaction") return null;
  const transaction = typeof data.transaction === "string" ? data.transaction.trim() : "";
  if (!transaction || !/^[A-Za-z0-9+/]+=*$/.test(transaction)) return null;

  let next: NextLink | null = null;
  const rawNext = isRecord(data.links) ? data.links.next : undefined;
  if (rawNext !== undefined) {
    // A next step we can't read must not be dropped silently: the chain depends on it.
    if (!isRecord(rawNext)) return null;
    if (rawNext.type === "post") {
      const href = text(rawNext.href);
      if (!href) return null;
      next = { type: "post", href };
    } else if (rawNext.type === "inline") {
      const action = parseAction(rawNext.action, selfHref);
      if (!action) return null;
      next = { type: "inline", action };
    } else {
      return null;
    }
  }

  return { type: "transaction", transaction, message: text(data.message) ?? undefined, next };
}

/** spec: ActionError is `{ message }`. The server's own words are shown as they are. */
export function errorMessage(data: unknown, fallback: string): string {
  return (isRecord(data) && text(data.message)) || fallback;
}

/* ------------------------------------------------------------------ */
/* Requests                                                            */
/* ------------------------------------------------------------------ */

const UNREACHABLE = "Couldn't reach DustStock. Check your connection and try again.";
const UNREADABLE = "DustStock sent back something we couldn't read. Nothing was sent. Please try again.";

async function call(
  path: string,
  init: RequestInit,
  failed: string
): Promise<ActionResult<unknown>> {
  // Belt and braces: `path` always comes from resolveActionUrl, and is checked again here.
  if (!path.startsWith(ACTIONS_PREFIX)) return { ok: false, message: UNREADABLE };
  let res: Response;
  try {
    res = await fetch(path, { ...init, cache: "no-store", credentials: "same-origin" });
  } catch {
    return { ok: false, message: UNREACHABLE };
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) return { ok: false, message: errorMessage(data, failed) };
  return { ok: true, data };
}

function post(path: string, body: Record<string, string>, failed: string, signal?: AbortSignal) {
  return call(
    path,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal,
    },
    failed
  );
}

/** GET the card. */
export async function fetchAction(path: string, signal?: AbortSignal): Promise<ActionResult<ActionCardData>> {
  const res = await call(
    path,
    { method: "GET", headers: { Accept: "application/json" }, signal },
    "We couldn't load this right now. Please try again."
  );
  if (!res.ok) return res;
  const action = parseAction(res.data, path);
  return action ? { ok: true, data: action } : { ok: false, message: UNREADABLE };
}

/** POST `{ account }` (spec: ActionPostRequest) and expect a transaction to sign. */
export async function requestTransaction(
  path: string,
  account: string,
  signal?: AbortSignal
): Promise<ActionResult<TransactionResponse>> {
  const res = await post(path, { account }, "We couldn't prepare this right now. Nothing was sent. Please try again.", signal);
  if (!res.ok) return res;
  const tx = parseTransactionResponse(res.data, path);
  return tx ? { ok: true, data: tx } : { ok: false, message: UNREADABLE };
}

/**
 * POST `{ account, signature }` (spec: NextActionPostRequest) to a `links.next` callback and
 * expect the next card (another action, or a completed one).
 */
export async function requestNextAction(
  path: string,
  account: string,
  signature: string,
  signal?: AbortSignal
): Promise<ActionResult<ActionCardData>> {
  const res = await post(
    path,
    { account, signature },
    "We couldn't load the next step right now. Your last swap is not affected.",
    signal
  );
  if (!res.ok) return res;
  const action = parseAction(res.data, path);
  return action
    ? { ok: true, data: action }
    : { ok: false, message: "We couldn't read the next step. Your last swap is not affected." };
}
