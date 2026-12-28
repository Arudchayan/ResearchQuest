import { createClient } from "npm:@supabase/supabase-js@2.49.1";
import { getVerifiedJwtUser } from "../api/_shared/auth.ts";
import { buildCorsHeaders } from "../api/_shared/cors.ts";
import { databaseLimits } from "../_shared/rateLimit.ts";
import { createDeleteAccountHandler } from "./handler.ts";

const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };

function client(key: "SUPABASE_ANON_KEY" | "SUPABASE_SERVICE_ROLE_KEY") {
  const url = Deno.env.get("SUPABASE_URL");
  const secret = Deno.env.get(key);
  if (!url || !secret) throw new Error("Account deletion is not configured.");
  return createClient(url, secret, { auth });
}

Deno.serve(createDeleteAccountHandler({
  enabled: Deno.env.get("ENABLE_ACCOUNT_DELETION") === "true",
  cors: buildCorsHeaders,
  getUser: getVerifiedJwtUser,
  async reauthenticate(email, password) {
    // Isolate the password-authenticated session from the administrative client.
    const { data, error } = await client("SUPABASE_ANON_KEY").auth.signInWithPassword({ email, password });
    return error ? null : data.user?.id ?? null;
  },
  async deleteUser(id) {
    const { error } = await client("SUPABASE_SERVICE_ROLE_KEY").auth.admin.deleteUser(id, false);
    return !error;
  },
  sharedLimits: databaseLimits(() => client("SUPABASE_SERVICE_ROLE_KEY")),
  audit: (outcome) => console.info("[RQ] account deletion", outcome),
}));
