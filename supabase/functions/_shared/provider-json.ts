// Metadata endpoints return JSON documents, not file downloads.
const MAX_PROVIDER_JSON_BYTES = 4 * 1024 * 1024;

export async function readProviderJson<T>(
  response: Response,
  maxBytes = MAX_PROVIDER_JSON_BYTES,
): Promise<T> {
  if (!response.body) throw new Error("Missing provider response body");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parts: string[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(parts.join("") + decoder.decode()) as T;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        // Do not wait for the provider to acknowledge cancellation.
        void reader.cancel().catch(() => {});
        throw new Error("Provider response exceeded the JSON size limit");
      }
      parts.push(decoder.decode(value, { stream: true }));
    }
  } finally {
    reader.releaseLock();
  }
}
