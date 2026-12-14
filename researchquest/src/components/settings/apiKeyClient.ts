import { isDemoMode, supabase } from "../../lib/supabase";

export const apiKeyScopes = [
  "keys:read", "keys:write", "notes:read", "notes:write", "papers:read", "papers:write",
  "ideas:read", "ideas:write", "topics:read", "topics:write", "tasks:read", "tasks:write",
  "goals:read", "goals:write", "feeds:read", "feeds:write", "feeds:ingest",
] as const;
export type ApiKeyScope = (typeof apiKeyScopes)[number];
export type KeyExpiry = 30 | 90 | 365;

export interface ApiKeyMetadata {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
}

export class ApiKeyRequestError extends Error {
  constructor(readonly status?: number) { super("API key request failed"); }
}

function keyMetadata(row: ApiKeyMetadata): ApiKeyMetadata {
  const { id, name, key_prefix, scopes, created_at, last_used_at, expires_at, revoked_at } = row;
  return { id, name, key_prefix, scopes, created_at, last_used_at, expires_at, revoked_at };
}

async function request<T>(
  owner: string,
  signal: AbortSignal,
  method: "GET" | "POST" | "DELETE",
  id?: string,
  body?: Record<string, unknown>,
) {
  if (isDemoMode) throw new ApiKeyRequestError(401);
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (signal.aborted || sessionError || session?.user.id !== owner) throw new ApiKeyRequestError(401);
  const path = "api/v1/keys" + (id ? "/" + encodeURIComponent(id) : "");
  const { data, error, response } = await supabase.functions.invoke<T>(path, {
    method, signal, headers: { Authorization: "Bearer " + session.access_token },
    ...(body ? { body } : {}),
  });
  if (error) throw new ApiKeyRequestError(response?.status);
  return data as T;
}

export async function listApiKeys(owner: string, signal: AbortSignal) {
  const { data } = await request<{ data: ApiKeyMetadata[] }>(owner, signal, "GET");
  return data.map(keyMetadata);
}

export async function createApiKey(owner: string, signal: AbortSignal, name: string, scopes: ApiKeyScope[], days: KeyExpiry) {
  const { key, api_key } = await request<{ key: string; api_key: ApiKeyMetadata }>(owner, signal, "POST", undefined, {
    name, scopes, expires_at: new Date(Date.now() + days * 86_400_000).toISOString(),
  });
  if (!/^rq_[0-9a-f]{64}$/.test(key)) throw new ApiKeyRequestError();
  return { key, metadata: keyMetadata(api_key) };
}

export async function revokeApiKey(owner: string, signal: AbortSignal, id: string) {
  await request(owner, signal, "DELETE", id);
}
