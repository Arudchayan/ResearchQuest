# Contributing

Please read the [code of conduct](CODE_OF_CONDUCT.md). Report security problems
as [SECURITY.md](SECURITY.md) describes, not in a public issue.

## Set up

Node 22 and pnpm 10. All commands run from `researchquest/`.

```sh
pnpm install
pnpm run dev
```

Use the demo workspace for interface work; see the [README](README.md) for a
real backend. Never commit `.env` files or keys.

## Before you push

```sh
pnpm check
```

It runs lint, type checks, the debt ratchets, the design-token gate and the
unit tests. Strict type errors and lint warnings are counted in
`ratchet-baseline.json` and may only fall. After removing some, record it with
`pnpm run check:ratchets --update`.

## Tests

| Command | Runs |
| --- | --- |
| `pnpm run test` | Unit tests, watching |
| `pnpm run test:run` | Unit tests once |
| `pnpm run test:coverage` | With coverage floors (`coverage-floors.json`) |
| `pnpm run test:e2e` | Browser specs against a dev server |
| `pnpm run test:first-run` | The first-visit demo path |
| `pnpm run test:build` | What the production bundle must not contain |
| `pnpm run test:faults` | Plants known bugs in a copy and reports any no test catches |

- Component, hook and store tests run in jsdom. Other `.test.ts` files run in
  Node; add `// @vitest-environment jsdom` as the first line if one needs a browser.
- Database replica tests under `src/test/supabase/` are skipped unless
  PostgreSQL 17 is installed. CI installs it.
- Browser specs need Chromium once: `pnpm exec playwright install chromium`.
- Edge function tests use Deno: see `.github/workflows/ci.yml` for the commands.
- A test should fail for the bug it names. Wait for a state, not for a delay.

## Pull requests

Branch from `master`, keep the change focused, add tests for behaviour you
change, and update the docs that describe it. Add user-visible changes to
[CHANGELOG.md](CHANGELOG.md). The required CI check is **CI result**.

## Conventions

- Strict TypeScript; no new `any`.
- Zustand for shared state, with `useShallow` selectors.
- Tailwind with the tokens in [DESIGN.md](researchquest/DESIGN.md).
- Views are listed in `src/lib/router.ts`.
