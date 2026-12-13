import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import type { EdgePaperDependencies } from "./edge-paper-dependencies.ts";

function getRequiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    console.error(
      `[FATAL] Required environment variable "${name}" is not set.`,
    );
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const paperEdgeDependencies: EdgePaperDependencies = {
  async authenticate(authorization) {
    const client = createClient(
      getRequiredEnv("SUPABASE_URL"),
      getRequiredEnv("SUPABASE_ANON_KEY"),
      { global: { headers: { Authorization: authorization } } },
    );
    const { data: { user }, error } = await client.auth.getUser();
    return error || !user ? null : user.id;
  },
  fetch: (input, init) => fetch(input, init),
  readEnv: (name) => Deno.env.get(name),
};
