# ResearchQuest

[![CI](https://github.com/Arudchayan/ResearchQuest/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/Arudchayan/ResearchQuest/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

ResearchQuest helps you test your ideas against what you have read.

It keeps papers, notes, ideas and topics together, links each idea to the
evidence for and against it, and plans the day's work around them. It is in
alpha. Live demo: [research-quest-wine.vercel.app](https://research-quest-wine.vercel.app)
(choose **Use demo workspace**; no account needed).

## What is in it

- **Papers**: add by DOI, Crossref search, BibTeX, RIS or by hand; reading
  status and evidence clips. Imports list whatever a file holds that is not
  kept. Cite in APA 7, MLA 9, Chicago 17 or Harvard (Cite Them Right).
- **Notes**: Markdown with links to papers and ideas.
- **Ideas**: what would support or falsify each one, and the sources on both sides.
- **Topics**: a brief that gathers related papers, notes and ideas.
- **Today, tasks and focus**: a short plan for the day and a timer.
- **Feeds** (alpha): triage leads into papers, tasks or notes. Nothing ingests
  feeds automatically yet.
- **Your data**: export, restore and backup checks.

## Run it

Needs Node 22 (see `.nvmrc`) and pnpm 10.

```sh
cd researchquest
pnpm install
pnpm run dev        # http://localhost:5173
```

Without any configuration the app offers the demo workspace, which stores
sample data in your browser only. To use your own Supabase project:

```sh
cp .env.example .env   # set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
```

Create its tables first, on an empty project:

```sh
pnpm run db:bootstrap -- --database-url "$DATABASE_URL"   # needs psql
```

Every `VITE_*` value is built into the browser bundle, so never put a password
or a service key in one.

## Layout

| Path | Contents |
| --- | --- |
| `researchquest/src` | React app: `components`, `hooks`, `store`, `lib`, `utils` |
| `researchquest/e2e` | Playwright specs |
| `researchquest/scripts` | Build, release and database checks |
| `supabase/baseline.sql` | Schema for a new project, generated from the migration history |
| `supabase/migrations` | Schema changes for existing projects, applied one at a time |
| `supabase/functions` | Deno edge functions: [`api`](supabase/functions/api/README.md), `fetch-paper`, `deep-research`, `delete-account` |
| `docs` | [Deploy](docs/deploy-runbook.md), [schema operations](docs/schema-operations.md), [study-link handoff](docs/learning-platform-handoff.md) |

## Deploy

The app is a static Vite build (`pnpm run build`, output `researchquest/dist`)
hosted on Vercel with `researchquest` as the root directory;
`researchquest/vercel.ts` holds the routing and headers. The edge functions
accept browser requests only from the origins in their `ALLOWED_ORIGINS` secret.
See the [deploy runbook](docs/deploy-runbook.md) before changing production.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md).
Report vulnerabilities privately, as [SECURITY.md](SECURITY.md) describes.

MIT licence: [LICENSE](LICENSE).
