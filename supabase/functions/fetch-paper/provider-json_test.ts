import { deepStrictEqual, rejects, strictEqual } from "node:assert/strict";
import { readProviderJson } from "../_shared/provider-json.ts";

Deno.test("provider JSON: accepts exact UTF-8 byte limit across chunk boundaries", async () => {
  const bytes = new TextEncoder().encode('{"text":"café"}');
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      // Split the two bytes of é between chunks.
      controller.enqueue(bytes.slice(0, 13));
      controller.enqueue(bytes.slice(13));
      controller.close();
    },
  });
  deepStrictEqual(
    await readProviderJson(new Response(stream), bytes.byteLength),
    { text: "café" },
  );
});

Deno.test("provider JSON: enforces the byte limit even without Content-Length", async () => {
  const bytes = new TextEncoder().encode('{"text":"café"}');
  let canceled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.slice(0, 10));
      controller.enqueue(bytes.slice(10));
    },
    cancel() {
      canceled = true;
    },
  });
  await rejects(
    readProviderJson(new Response(stream), bytes.byteLength - 1),
    /exceeded the JSON size limit/,
  );
  strictEqual(canceled, true);
});

Deno.test("provider JSON: preserves malformed and missing body failures", async () => {
  await rejects(readProviderJson(new Response("{")), SyntaxError);
  await rejects(
    readProviderJson(new Response(null)),
    /Missing provider response body/,
  );
});
