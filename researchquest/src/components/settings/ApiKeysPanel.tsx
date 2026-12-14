import { useEffect, useRef, useState, type FormEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Button } from "../ui/button";
import {
  ApiKeyRequestError, apiKeyScopes, createApiKey, listApiKeys, revokeApiKey,
  type ApiKeyMetadata, type ApiKeyScope, type KeyExpiry,
} from "./apiKeyClient";

const apiDocs = "https://github.com/Arudchayan/ResearchQuest/blob/master/supabase/functions/api/README.md";
const formatDate = (date: string | null, empty: string) => date ? new Date(date).toLocaleString() : empty;
const active = (key: ApiKeyMetadata) => !key.revoked_at && (!key.expires_at || Date.parse(key.expires_at) > Date.now());

interface ApiAccessDialogProps {
  owner: string;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}

export function ApiAccessDialog({ owner, onClose, onCloseAutoFocus }: ApiAccessDialogProps) {
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-tooltip bg-overlay" />
        <Dialog.Content onCloseAutoFocus={onCloseAutoFocus} className="fixed left-1/2 top-1/2 z-tooltip max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-surface border border-border-subtle bg-bg-surface p-4 text-text-primary shadow-lg sm:p-6">
          <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-xl font-semibold">API access</Dialog.Title>
              <Dialog.Description className="text-small text-text-secondary">Manage keys for applications that connect to your workspace.</Dialog.Description>
            </div>
            <Dialog.Close asChild><Button variant="outline" type="button">Close</Button></Dialog.Close>
          </header>
          <ApiKeysPanel key={owner} owner={owner} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ApiKeysPanel({ owner }: { owner: string }) {
  const lifetime = useRef<AbortController | null>(null);
  const [keys, setKeys] = useState<ApiKeyMetadata[] | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<ApiKeyScope[]>([]);
  const [expiry, setExpiry] = useState<KeyExpiry>(90);
  const [revoke, setRevoke] = useState<string | null>(null);
  // The raw key belongs only to this mounted dialog, not the list or a global store.
  const [secret, setSecret] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState("");
  const secretHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    void listApiKeys(owner, controller.signal).then(
      (rows) => { if (!controller.signal.aborted) { setKeys(rows); setBusy(false); } },
      () => { if (!controller.signal.aborted) { setError("Couldn’t load API keys."); setBusy(false); } },
    );
    return () => controller.abort();
  }, [owner]);

  useEffect(() => { if (secret) secretHeading.current?.focus(); }, [secret]);

  async function run(action: (signal: AbortSignal) => Promise<void>, fallback: string) {
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted || busy) return;
    setBusy(true);
    setError("");
    try {
      await action(signal);
    } catch (error) {
      if (!signal.aborted) setError(error instanceof ApiKeyRequestError && error.status === 409
        ? "You can have up to 10 active keys. Revoke one to create another."
        : fallback);
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() || !scopes.length || secret) return;
    void run(async (signal) => {
      const result = await createApiKey(owner, signal, name.trim(), scopes, expiry);
      if (signal.aborted) return;
      setKeys((rows) => [result.metadata, ...(rows ?? [])]);
      setSecret(result.key);
      setCopyStatus("");
      setName("");
      setScopes([]);
    }, "Couldn’t confirm key creation. Reload the list before trying again.");
  }

  function revokeConfirmed(id: string) {
    void run(async (signal) => {
      await revokeApiKey(owner, signal, id);
      if (signal.aborted) return;
      setKeys((rows) => rows?.map((row) => row.id === id ? { ...row, revoked_at: new Date().toISOString() } : row) ?? null);
      setRevoke(null);
    }, "Couldn’t revoke this key. Reload the list and try again.");
  }

  async function copySecret() {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret);
      setCopyStatus("Copied.");
    } catch {
      setCopyStatus("Copy didn’t work. Select the key and copy it manually.");
    }
  }

  const limitReached = (keys?.filter(active).length ?? 0) >= 10;
  return (
    <section className="space-y-4" aria-label="API keys">
      <a href={apiDocs} target="_blank" rel="noreferrer" className="text-small underline">API documentation</a>
      {error && <p role="alert" className="text-small text-warning">{error}</p>}
      <Button type="button" variant="outline" disabled={busy} onClick={() => void run(async (signal) => {
        const rows = await listApiKeys(owner, signal);
        if (!signal.aborted) setKeys(rows);
      }, "Couldn’t load API keys.")}>Reload keys</Button>
      {busy && <p role="status">Working…</p>}
      {secret && (
        <div className="space-y-2 rounded-surface border border-border-subtle bg-bg-base p-3">
          <h3 ref={secretHeading} tabIndex={-1} className="font-semibold">Copy your new API key</h3>
          <p className="text-small">Save it somewhere secure. It won’t be shown again after you dismiss it or close Settings.</p>
          <code className="block select-all break-all" aria-label="New API key">{secret}</code>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void copySecret()}>Copy key</Button>
            <Button type="button" variant="outline" onClick={() => { setSecret(null); setCopyStatus(""); }}>Dismiss key</Button>
          </div>
          {copyStatus && <p role="status">{copyStatus}</p>}
        </div>
      )}
      {limitReached && <p>10 active keys. Revoke one before creating another.</p>}
      <form onSubmit={create} className="space-y-3">
        <fieldset disabled={busy || keys === null || limitReached || Boolean(secret)} className="space-y-3">
          <legend className="font-semibold">Create a key</legend>
          <label className="block">Key name
            <input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)}
              className="block w-full rounded-control border border-border-subtle bg-bg-base px-2 py-1" />
          </label>
          <label className="block">Expires after
            <select value={expiry} onChange={(event) => setExpiry(Number(event.target.value) as KeyExpiry)}
              className="ms-2 rounded-control border border-border-subtle bg-bg-base px-2 py-1">
              {[30, 90, 365].map((days) => <option key={days} value={days}>{days} days</option>)}
            </select>
          </label>
          <fieldset>
            <legend>Permissions (none selected by default)</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {apiKeyScopes.map((scope) => (
                <label key={scope} className="flex items-center gap-1 text-small">
                  <input type="checkbox" checked={scopes.includes(scope)} onChange={(event) =>
                    setScopes((picked) => event.target.checked ? [...picked, scope] : picked.filter((item) => item !== scope))} />
                  {scope}
                </label>
              ))}
            </div>
          </fieldset>
          <Button type="submit" disabled={!name.trim() || scopes.length === 0}>Create key</Button>
        </fieldset>
      </form>
      {keys?.length === 0 && <p>No API keys yet.</p>}
      <ul className="space-y-2">
        {keys?.map((key) => (
          <li key={key.id} className="space-y-2 rounded-surface border border-border-subtle p-3">
            <h3 className="break-words font-semibold">{key.name} <code className="text-small">{key.key_prefix}…</code></h3>
            <p className="break-words text-small">{key.scopes.join(", ")}</p>
            <dl className="grid grid-cols-2 gap-2 text-small sm:grid-cols-4">
              <div><dt>Created</dt><dd>{formatDate(key.created_at, "Unknown")}</dd></div>
              <div><dt>Last used</dt><dd>{formatDate(key.last_used_at, "Never")}</dd></div>
              <div><dt>Expires</dt><dd>{formatDate(key.expires_at, "Never")}</dd></div>
              <div><dt>Revoked</dt><dd>{formatDate(key.revoked_at, "No")}</dd></div>
            </dl>
            {key.revoked_at === null && (revoke === key.id ? (
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="destructive" disabled={busy} onClick={() => revokeConfirmed(key.id)}>Confirm revoke</Button>
                <Button type="button" variant="outline" disabled={busy} onClick={() => setRevoke(null)}>Cancel</Button>
              </div>
            ) : (
              <Button type="button" variant="outline" disabled={busy} aria-label={`Revoke ${key.name}`} onClick={() => setRevoke(key.id)}>Revoke</Button>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}
