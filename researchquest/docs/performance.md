# Lighthouse performance checks

Lighthouse runs three simulated mobile navigations to the seeded topic in a local
production build, without credentials or learner data. This is a controlled CI
measurement, not real-user telemetry or a production availability check.

Use Node 22.19 or newer. Run from `researchquest/` after installing dependencies
with the frozen lockfile:

```sh
PLAYWRIGHT_TEST_NO_SUPABASE=1 VITE_DEMO_MODE=1 pnpm run build:prod
pnpm run lhci
node scripts/lighthouse-summary.mjs
```

Use a local Chrome installation, or set `CHROME_PATH` to its executable.
Reports stay in `.lighthouseci/` locally and in GitHub Actions artifacts on PRs.
The summary uses the median of each metric across the three runs.

| Metric | Budget | Initial local median |
| --- | ---: | ---: |
| Performance | ≥ 0.80 | 0.81 |
| Accessibility | ≥ 0.95 | 1.00 |
| Best practices | ≥ 0.95 | 0.96 |
| SEO | ≥ 0.90 | 0.66 |
| LCP | ≤ 3,000 ms | 5,074 ms |
| CLS | ≤ 0.10 | <0.001 |
| TBT | ≤ 300 ms | 86 ms |

Local baseline: three runs on master `983f932`, Chromium 158, Lighthouse 13.8.
The workspace is intentionally excluded from indexing (`Disallow: /topics`);
its SEO score is reported but is not a public landing-page result. The LCP
baseline also misses the target. Do not lift the budgets or make the job
required on the basis of this baseline alone: first resolve the LCP miss and
measure SEO on the public landing page separately.

The local assertion exits nonzero on a failed budget. In CI, collection is
required and assertions are advisory during the initial observation week.
After reviewing the baseline and variation on the hosted runner, remove the
assertion step's `continue-on-error` and make the Lighthouse job required
through the normal repository controls.

To reproduce the regression control, use a disposable checkout only. After
building, run these commands from `researchquest/`. The fixture changes only
build output and is removed at the end; do not deploy it.

```sh
(
  set -eu
  original=$(mktemp)
  cp dist/index.html "$original"
  trap 'cp "$original" dist/index.html; rm -f "$original" dist/lighthouse-regression-only.js' EXIT
  node --input-type=module - <<'JS'
import { readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
const index = readFileSync("dist/index.html", "utf8");
if (!index.includes("</title>")) throw new Error("Build entry point not found");
writeFileSync("dist/lighthouse-regression-only.js",
  "/*" + randomBytes(375_000).toString("base64")
    + "*/\nconst start = performance.now(); while (performance.now() - start < 2000) {}\n");
writeFileSync("dist/index.html", index.replace("</title>",
  '</title>\n<script src="/lighthouse-regression-only.js"></script>'));
JS
  pnpm run lhci
)
```

On the same local build, the throwaway fixture lowered median performance from
0.81 to 0.26 and raised TBT from 86 ms to 4,000 ms. Both new assertion failures
were reported, and the command returned exit code 1. The fixture was removed.
