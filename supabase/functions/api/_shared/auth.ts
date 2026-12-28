import {
  createClient,
  SupabaseClient,
} from "npm:@supabase/supabase-js@2.49.1";
import {
  errorResponse,
  hasScope,
  parseBearerToken,
  sha256Hex,
} from "./http.ts";
import { logSideEffectFailure, withCause } from "./requestReference.ts";
import {
  consumeRateLimit,
  databaseLimits,
  type RateLimitResult,
  throttledHeaders,
} from "../../_shared/rateLimit.ts";

export interface AuthContext {
  userId: string;
  apiKeyId: string | null;
  scopes: string[];
  authMode: "api_key" | "jwt";
  supabaseAdmin: SupabaseClient;
  supabaseUser: SupabaseClient;
}

let serviceClient: SupabaseClient | null = null;
let anonBaseClient: SupabaseClient | null = null;

function getServiceClient(): SupabaseClient {
  if (serviceClient) return serviceClient;
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  serviceClient = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return serviceClient;
}

function getAnonBaseClient(): SupabaseClient {
  if (anonBaseClient) return anonBaseClient;
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anonKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_ANON_KEY");
  }
  anonBaseClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return anonBaseClient;
}

export async function getVerifiedJwtUser(token: string) {
  const { data, error } = await getAnonBaseClient().auth.getUser(token);
  return error ? null : data.user;
}

function getAnonClient(jwt: string): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anonKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_ANON_KEY");
  }
  return createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const MINUTE_MS = 60_000;
const KEY_REQUESTS_PER_MINUTE = 60;
/** The app loads several lists per page and may be open in several tabs. */
const SESSION_REQUESTS_PER_MINUTE = 300;
const REJECTED_KEYS_PER_MINUTE = 30;

const sharedLimits = databaseLimits(getServiceClient);

declare const EdgeRuntime:
  | { waitUntil(work: Promise<unknown>): void }
  | undefined;

/**
 * Lets `work` finish after the response is sent where the runtime can keep the
 * instance alive for it. Elsewhere the caller waits, because an instance may stop
 * as soon as it has answered.
 */
async function afterResponse(work: Promise<void>): Promise<void> {
  if (typeof EdgeRuntime === "undefined") await work;
  else EdgeRuntime.waitUntil(work);
}

/** Stamps when a key was last used, at most once a minute for a busy key. */
async function recordKeyUse(
  admin: SupabaseClient,
  id: string,
  lastUsedAt: string | null,
): Promise<void> {
  const now = Date.now();
  if (lastUsedAt && now - Date.parse(lastUsedAt) < MINUTE_MS) return;
  try {
    const { error } = await admin
      .from("api_keys")
      .update({ last_used_at: new Date(now).toISOString() })
      .eq("id", id);
    if (error) logSideEffectFailure("record key use", error);
  } catch (err) {
    logSideEffectFailure("record key use", err);
  }
}

function throttled(limit: RateLimitResult, corsHeaders: Record<string, string>): Response {
  return errorResponse("RATE_LIMITED", "Rate limit exceeded", 429, {
    ...corsHeaders,
    ...throttledHeaders(limit),
  });
}

/** An IPv4 address as it is, an IPv6 one as its /64: a caller usually holds all of it. */
function networkOf(address: string): string {
  const bare = address.replace(/^::ffff:(?=\d+\.)/i, "");
  if (!bare.includes(":")) return bare;
  const [start, end] = bare.toLowerCase().split("::").map((part) => part.split(":").filter(Boolean));
  const zeros = end ? Array(Math.max(0, 8 - start.length - end.length)).fill("0") : [];
  const groups = [...start, ...zeros, ...(end ?? [])].slice(0, 4);
  return `${groups.map((group) => group.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/**
 * Where refused API keys are counted for the caller's network, or null when no
 * address arrived. Only `cf-connecting-ip` counts, because the platform sets it; a
 * caller can put anything in `x-forwarded-for`. The network is hashed with a
 * secret, so the database never holds it.
 */
async function rejectionCounter(req: Request): Promise<string | null> {
  const address = req.headers.get("cf-connecting-ip")?.trim();
  if (!address) return null;
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  return `rejected-keys:${await sha256Hex(`${secret}:${networkOf(address)}`)}`;
}

export async function authenticateRequest(
  req: Request,
  corsHeaders: Record<string, string>,
): Promise<AuthContext | Response> {
  const token = parseBearerToken(req.headers.get("Authorization"));
  if (!token) {
    return errorResponse(
      "UNAUTHORIZED",
      "Missing or invalid Authorization header",
      401,
      corsHeaders,
    );
  }

  try {
    const supabaseAdmin = getServiceClient();

    // API key path: rq_...
    if (token.startsWith("rq_")) {
      const keyHash = await sha256Hex(token);
      const { data: keyRow, error } = await supabaseAdmin
        .from("api_keys")
        .select("id, user_id, scopes, expires_at, revoked_at, last_used_at")
        .eq("key_hash", keyHash)
        .maybeSingle();

      if (error) throw error;

      const rejection = !keyRow
        ? "Invalid API key"
        : keyRow.revoked_at
        ? "API key revoked"
        : keyRow.expires_at && new Date(keyRow.expires_at).getTime() < Date.now()
        ? "API key expired"
        : null;
      if (!keyRow || rejection) {
        // Only refused keys are counted and turned away: others who share the
        // address keep working.
        const rejections = await rejectionCounter(req);
        if (rejections) {
          const count = await consumeRateLimit(
            sharedLimits,
            rejections,
            REJECTED_KEYS_PER_MINUTE,
            MINUTE_MS,
          );
          if (!count.allowed) return throttled(count, corsHeaders);
        }
        return errorResponse("UNAUTHORIZED", rejection!, 401, corsHeaders);
      }

      const limit = await consumeRateLimit(
        sharedLimits,
        `key:${keyRow.id}`,
        KEY_REQUESTS_PER_MINUTE,
        MINUTE_MS,
      );
      if (!limit.allowed) return throttled(limit, corsHeaders);

      await afterResponse(recordKeyUse(supabaseAdmin, keyRow.id, keyRow.last_used_at));

      return {
        userId: keyRow.user_id,
        apiKeyId: keyRow.id,
        scopes: keyRow.scopes ?? [],
        authMode: "api_key",
        supabaseAdmin,
        supabaseUser: supabaseAdmin,
      };
    }

    // JWT session path (for key management from the app)
    const supabaseUser = getAnonClient(token);
    const user = await getVerifiedJwtUser(token);
    if (!user) {
      return errorResponse(
        "UNAUTHORIZED",
        "Invalid session token",
        401,
        corsHeaders,
      );
    }

    const limit = await consumeRateLimit(
      sharedLimits,
      `session:${user.id}`,
      SESSION_REQUESTS_PER_MINUTE,
      MINUTE_MS,
    );
    if (!limit.allowed) return throttled(limit, corsHeaders);

    return {
      userId: user.id,
      apiKeyId: null,
      scopes: ["*"],
      authMode: "jwt",
      supabaseAdmin,
      supabaseUser,
    };
  } catch (err) {
    return withCause(
      errorResponse(
        "CONFIG_ERROR",
        "Authentication configuration error",
        500,
        corsHeaders,
      ),
      "authenticate",
      err,
    );
  }
}

export function requireScopes(
  ctx: AuthContext,
  required: string[],
  corsHeaders: Record<string, string>,
): Response | null {
  for (const scope of required) {
    if (!hasScope(ctx.scopes, scope)) {
      return errorResponse(
        "FORBIDDEN",
        `Missing required scope: ${scope}`,
        403,
        corsHeaders,
      );
    }
  }
  return null;
}

export async function writeAudit(
  ctx: AuthContext,
  action: string,
  resource: string | undefined,
  statusCode: number,
  req: Request,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  try {
    const { error } = await ctx.supabaseAdmin.from("api_key_audit").insert({
      api_key_id: ctx.apiKeyId,
      user_id: ctx.userId,
      action,
      resource: resource ?? null,
      status_code: statusCode,
      ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      user_agent: req.headers.get("user-agent") ?? null,
      metadata,
    });
    if (error) logSideEffectFailure("write audit", error);
  } catch (err) {
    logSideEffectFailure("write audit", err);
  }
}
