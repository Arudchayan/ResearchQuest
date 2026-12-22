/**
 * Production stand-in for `@supabase/storage-js` (aliased in vite.config.ts).
 *
 * supabase-js always constructs a Storage client, but ResearchQuest keeps no
 * files in Supabase Storage. To start using `supabase.storage`, delete the
 * alias and this file so the real client is bundled again.
 */
export class StorageApiError extends Error {}

export class StorageClient {
  from(): never {
    throw new Error(
      "Supabase Storage is not bundled. Remove the @supabase/storage-js alias in vite.config.ts to use it.",
    );
  }
}
