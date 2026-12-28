import { realpathSync } from "node:fs"
import path from "path"
import react from "@vitejs/plugin-react"
import { defineConfig, loadEnv } from "vite"
import { contentSecurityPolicy } from "./scripts/content-security-policy"
import { sharedChunks } from "./scripts/shared-chunks"
import sourceIdentifierPlugin from 'vite-plugin-source-identifier'

const repoRoot = path.resolve(__dirname, "..")
const fontPackages = ["stix-two-text", "source-sans-3"].map((family) =>
  realpathSync(path.resolve(__dirname, "node_modules", "@fontsource-variable", family)),
)

let shared: ReturnType<typeof sharedChunks> | undefined

export default defineConfig(({ mode, command }) => {
  // ENV PLUMBING — intentionally non-standard; keep all three pieces together.
  // Native Vite semantics (default envDir + VITE_* only + no define override)
  // would change behavior, so this stays until every consumer below migrates:
  // 1. Root + local merge (local wins): contributors keep backend credentials
  //    in the repo-root `.env` (see `/.env.example`), while `researchquest/`
  //    holds the documented template. Native `envDir` loads exactly one dir.
  // 2. NEXT_PUBLIC_* alias: CI's env-guard passes Supabase credentials via
  //    `NEXT_PUBLIC_SUPABASE_URL` secrets
  //    (`.github/workflows/ci.yml` + `scripts/check-supabase-env.mjs`).
  //    Dropping the alias breaks that gate.
  // 3. `define:` override + PLAYWRIGHT_TEST_NO_SUPABASE: Playwright smoke
  //    runs Vite with empty VITE_* vars, but loadEnv would still read `.env`
  //    from disk; the define hack is what forces the empty no-backend build.
  // Vercel is unaffected (native VITE_* project vars flow through the same
  // merge). Safe future simplification requires: single-.env convention,
  // CI guard on VITE_* only, and a non-define Playwright override.
  const merged = { ...loadEnv(mode, repoRoot, ""), ...loadEnv(mode, __dirname, "") }
  const forceNoSupabase = process.env.PLAYWRIGHT_TEST_NO_SUPABASE === "1"
  const supabaseUrl = forceNoSupabase
    ? ""
    : merged.VITE_SUPABASE_URL || merged.NEXT_PUBLIC_SUPABASE_URL || ""
  const supabaseAnonKey = forceNoSupabase
    ? ""
    : merged.VITE_SUPABASE_ANON_KEY || merged.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""

  return {
    envDir: repoRoot,
    define: {
      "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(supabaseUrl),
      "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify(supabaseAnonKey),
    },
    plugins: [
      react(),
      ...(command === "build" ? [{
        name: "rq-production-csp",
        transformIndexHtml(html: string) {
          const policy = contentSecurityPolicy(supabaseUrl, { allowLoopback: true });
          return html.replace(/(<meta http-equiv="Content-Security-Policy" content=")[^"]+(")/, (_match, begin, end) =>
            begin + policy + end);
        },
      }] : []),
      sourceIdentifierPlugin({
        enabled: command === 'serve',
        attributePrefix: 'data-matrix',
        includeProps: true,
      })
    ],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
        // supabase-js imports Storage unconditionally; the app never calls it.
        "@supabase/storage-js": path.resolve(__dirname, "./src/lib/storageUnavailable.ts"),
        // Passkeys in auth-js, and SVG attributes for notes that cannot hold an
        // SVG: imported by these paths, never reached (see the stand-in file).
        "./lib/webauthn": path.resolve(__dirname, "./src/lib/dependencyUnused.ts"),
        "./lib/svg.js": path.resolve(__dirname, "./src/lib/dependencyUnused.ts"),
        // @uiw/react-codemirror imports both; the note editor uses neither.
        "@codemirror/lint": path.resolve(__dirname, "./src/lib/codemirrorUnused.ts"),
        "@codemirror/theme-one-dark": path.resolve(__dirname, "./src/lib/codemirrorUnused.ts"),
        // @codemirror/lang-markdown imports it to colour raw HTML, which notes never render.
        "@codemirror/lang-html": path.resolve(__dirname, "./src/lib/codemirrorUnused.ts"),
      },
      dedupe: [
        '@codemirror/state',
        '@codemirror/view',
        '@codemirror/lang-markdown',
        '@uiw/react-codemirror',
      ],
    },
    optimizeDeps: {
      include: [
        '@codemirror/state',
        '@codemirror/view',
        '@codemirror/lang-markdown',
        '@uiw/react-codemirror',
      ],
    },
    preview: {
      port: 4173,
      strictPort: false,
    },
    server: {
      port: 5173,
      strictPort: false,
      host: true,
      fs: {
        allow: [__dirname, ...fontPackages],
      },
    },
    esbuild: { legalComments: "eof" },
    build: {
      // Compress the same production chunks without changing browser targets or lazy routes.
      minify: "terser",
      terserOptions: {
        // Vite defaults this on, but the build target already excludes Safari 10.
        safari10: false,
        compress: { passes: 2 },
        format: { comments: /^!|@preserve|@license|@cc_on/i },
        maxWorkers: 2,
      },
      rollupOptions: {
        output: {
          onlyExplicitManualChunks: true,
          manualChunks(id, graph) {
            if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return "react-vendor";
            if (/node_modules\/@supabase\/|\/(dependencyUnused|storageUnavailable)\./.test(id)) return "supabase";
            // The stand-ins are imported by CodeMirror's packages and import one, so they go with them: two
            // chunks that need each other can run in the wrong order.
            if (/node_modules\/(@codemirror|@lezer|@uiw|@marijn|@babel\/runtime|crelt|style-mod|w3c-keyname)\/|\/codemirrorUnused\./.test(id)) return "cm-core";
            shared ??= sharedChunks(path.resolve(__dirname, "src"), graph);
            return shared.get(id);
          },
        },
      },
      chunkSizeWarningLimit: 300,
    },
  }
})

