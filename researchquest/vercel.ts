import base from "./vercel.base.json";
import { contentSecurityPolicy } from "./scripts/content-security-policy";

export function makeVercelConfig(env: NodeJS.ProcessEnv = process.env) {
  const backend = env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL;
  if (env.VERCEL_ENV === "production" && !backend) {
    throw new Error("VITE_SUPABASE_URL is required to generate the production CSP");
  }
  return {
    ...base,
    headers: base.headers.map(rule => rule.source === "/(.*)" ? {
      ...rule,
      headers: [...rule.headers, {
        key: "Content-Security-Policy",
        value: contentSecurityPolicy(backend, { header: true }),
      }],
    } : rule),
  };
}

export const config = makeVercelConfig();
