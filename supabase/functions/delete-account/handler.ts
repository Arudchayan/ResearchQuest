import { errorResponse, jsonResponse, parseBearerToken } from "../api/_shared/http.ts";
import { consumeRateLimit, type SharedLimits, throttledHeaders } from "../_shared/rateLimit.ts";

type Identity = { id: string; email?: string };

export interface DeleteAccountDependencies {
  enabled: boolean;
  cors(req: Request): Record<string, string>;
  getUser(token: string): Promise<Identity | null>;
  reauthenticate(email: string, password: string): Promise<string | null>;
  deleteUser(id: string): Promise<boolean>;
  audit(outcome: "deleted" | "failed"): void;
  sharedLimits: SharedLimits;
}

export function createDeleteAccountHandler(deps: DeleteAccountDependencies) {
  return async (req: Request): Promise<Response> => {
    const headers = {
      ...deps.cors(req),
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Cache-Control": "no-store",
    };
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (req.method !== "POST") {
      return errorResponse("VALIDATION_ERROR", "Use POST.", 405, { ...headers, Allow: "POST, OPTIONS" });
    }
    if (!deps.enabled) {
      return errorResponse("NOT_FOUND", "Account deletion is not enabled on this deployment.", 404, headers);
    }
    const token = parseBearerToken(req.headers.get("Authorization"));
    if (!token || token.startsWith("rq_")) {
      return errorResponse("UNAUTHORIZED", "An active session is required.", 401, headers);
    }

    try {
      const user = await deps.getUser(token);
      if (!user?.email) {
        return errorResponse("UNAUTHORIZED", "An active password account is required.", 401, headers);
      }
      const limit = await consumeRateLimit(deps.sharedLimits, `delete-account:${user.id}`, 3, 60_000);
      if (!limit.allowed) {
        return errorResponse("RATE_LIMITED", "Wait before trying again.", 429, {
          ...headers, ...throttledHeaders(limit),
        });
      }

      const input: unknown = await req.json().catch(() => null);
      if (!input || typeof input !== "object" || Array.isArray(input) ||
          Object.keys(input).some((key) => key !== "confirmation" && key !== "password") ||
          !("confirmation" in input) || input.confirmation !== "DELETE" ||
          !("password" in input) || typeof input.password !== "string" ||
          input.password.length === 0 || input.password.length > 1024) {
        return errorResponse("VALIDATION_ERROR", "Type DELETE and enter your current password.", 400, headers);
      }
      if (await deps.reauthenticate(user.email, input.password) !== user.id) {
        return errorResponse("FORBIDDEN", "Could not verify your current password.", 403, headers);
      }
      if (!await deps.deleteUser(user.id)) {
        deps.audit("failed");
        return errorResponse("INTERNAL_ERROR", "Could not delete your account.", 500, headers);
      }
      deps.audit("deleted");
      return jsonResponse({ deleted: true }, 200, headers);
    } catch {
      deps.audit("failed");
      return errorResponse("INTERNAL_ERROR", "Could not complete account deletion.", 500, headers);
    }
  };
}
