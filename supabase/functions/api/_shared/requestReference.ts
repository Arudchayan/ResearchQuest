/**
 * Request references: every error response carries a generated opaque id, and
 * exactly one structured log event carries the same id.
 *
 * The event holds only values this module can vouch for: a route template
 * (never the raw path), status, error code, a fixed stage label and the
 * database or runtime error *code*. Error messages, details, request bodies,
 * tokens and user ids are left out because they can contain research content
 * or credentials.
 */
import { errorResponse } from "./http.ts";

interface FailureCause {
  stage: string;
  cause_code: string;
}

/** Why a response failed, kept off the response itself. */
const causes = new WeakMap<Response, FailureCause>();

const ROUTE_WORDS = new Set([
  "health",
  "openapi.json",
  "explore",
  "keys",
  "notes",
  "papers",
  "ideas",
  "topics",
  "tasks",
  "goals",
  "research_goals",
  "feed-sources",
  "feed-items",
  "attach",
  "detach",
  "promote",
]);
const HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]);

/** SQLSTATE / PostgREST code or error class name; never the message. */
export function causeCode(error: unknown): string {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  if (typeof code === "string" && /^[A-Z0-9]{3,10}$/.test(code)) return code;
  if (error instanceof Error && /^[A-Za-z]{1,40}$/.test(error.name)) {
    return error.name;
  }
  return "unknown";
}

/** Path with anything that is not a known route word replaced by `:param`. */
export function routeTemplate(path: string): string {
  const segments = path.split("/").slice(1).map((segment) => {
    const word = segment.replace(/:batchCreate$/, "");
    return ROUTE_WORDS.has(word) ? segment : ":param";
  });
  return `/${segments.slice(0, 4).join("/")}`;
}

/** Remembers why `response` failed so its one log event can say so. */
export function withCause(
  response: Response,
  stage: string,
  error: unknown,
): Response {
  causes.set(response, { stage, cause_code: causeCode(error) });
  return response;
}

/** A 500 whose cause is recorded for the log event, not shown to the caller. */
export function internalError(
  stage: string,
  error: unknown,
  message: string,
  headers: HeadersInit = {},
  details?: unknown,
): Response {
  return withCause(
    errorResponse("INTERNAL_ERROR", message, 500, headers, details),
    stage,
    error,
  );
}

/** Log a failure that did not change the response (audit, reading task). */
export function logSideEffectFailure(stage: string, error: unknown): void {
  console.error(JSON.stringify({
    event: "api_side_effect_failed",
    stage,
    cause_code: causeCode(error),
  }));
}

/**
 * Adds the reference to an error response and writes its log event. Responses
 * below 400 pass through untouched. The caller's own X-Request-Id is ignored so
 * a client cannot choose what appears in the logs.
 */
export async function attachRequestReference(
  req: Request,
  path: string,
  response: Response,
): Promise<Response> {
  if (response.status < 400) return response;

  const requestId = crypto.randomUUID();
  const text = await response.text();
  let body: { error?: Record<string, unknown> } | null = null;
  try {
    body = JSON.parse(text);
  } catch {
    // Not the JSON envelope: the header still carries the reference.
  }

  const event = JSON.stringify({
    event: "api_error",
    request_id: requestId,
    method: HTTP_METHODS.has(req.method) ? req.method : "OTHER",
    route: routeTemplate(path),
    status: response.status,
    code: body?.error?.code ?? null,
    ...causes.get(response),
  });
  if (response.status >= 500) console.error(event);
  else console.warn(event);

  const headers = new Headers(response.headers);
  headers.set("X-Request-Id", requestId);
  return new Response(
    body?.error
      ? JSON.stringify({ ...body, error: { ...body.error, request_id: requestId } })
      : text,
    { status: response.status, headers },
  );
}
