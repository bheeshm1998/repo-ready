# RepoReady

RepoReady is an AI developer-onboarding verifier. It reads the setup guidance a repository actually committed, diagnoses the obstacles a newcomer would hit, and — for repositories it can safely execute — follows the documented workflow in a controlled runner until a real health check passes.

Two paths, one product:

| Path | What happens | Claim it makes |
| --- | --- | --- |
| **Any public GitHub repository** | Shallow read-only clone, bounded static analysis, GPT-5.6 diagnosis grounded in committed evidence, suggested documentation patch. No code from the repository is ever executed. | "Here are the onboarding gaps your files prove." |
| **Bundled sample repository** | Everything above, plus allowlisted execution: install, documented startup, bounded recovery, PostgreSQL via Docker Compose, migration, and a nonce-verified `/health` response. | "A newcomer can run this — verified, with evidence." |

RepoReady never reports success it did not observe, and it never treats a legitimate prerequisite (an API key, a database, a GPU) as a repository defect.

## Prerequisites

- Node.js 20.9 or newer
- npm 10 or newer
- Git (used for the read-only shallow clone of public repositories)
- Docker Engine or Docker Desktop with the Compose v2 plugin — required only for the executed sample path
- Ports `3001`, `55432`, and `3210` available

The verified development platform is Windows 11 with Docker Desktop. The source uses cross-platform Node process APIs and resolves npm from both the Windows and POSIX installation layouts, so it is intended to work on current macOS and Linux hosts. Hosted serverless deployment is not supported: the executed path needs a persistent local process and Docker access.

## Install and run

```bash
npm ci
npm run demo
```

`npm run demo` runs preflight checks and starts RepoReady at [http://127.0.0.1:3210](http://127.0.0.1:3210). No credential is required — with `OPENAI_API_KEY` set, GPT-5.6 additionally plans the bounded recovery actions and refines the report wording.

### The two-minute demo

1. Open RepoReady and choose **Try sample repository**.
2. Review the documented, inferred, and missing setup facts.
3. Select **Start verification**.
4. Watch the timeline: the capability check, the GPT-5.6 recovery plan (and any action RepoReady re-inserted because evidence demanded it), the documented startup failing on a missing `DATABASE_URL`, the bounded recovery steps, and `/health` returning HTTP 200 with a matching run token.
5. Review the readiness conclusion, before/after metrics, evidence-backed findings, and the suggested README patch.
6. Refresh the page to show the report persists.
7. Paste **any public GitHub repository** into the URL field for a read-only onboarding review of a repository RepoReady has never seen.

## What the sample proves

The bundled fixture is a real Node 20 service backed by PostgreSQL 16. Its README intentionally omits required steps and claims the wrong port. RepoReady:

- discovers repository evidence without inventing facts;
- attempts the documented startup and captures the expected failure;
- applies only allowlisted recovery actions for `.env`, the declared Compose service, and the existing migration script;
- requires a real HTTP 200 from `/health` **carrying this run's token**, so a stray process on port 3001 can never be mistaken for success;
- distinguishes the optional `OPENAI_API_KEY` from required setup defects;
- generates a unified diff that `git apply` accepts against the sample README.

The expected conclusion is **Documentation gap — core application verified after 4 onboarding corrections.**

## Architecture

```text
Next.js UI and job API
        │
        ├── bounded static analyzer ──> typed repository signals + file evidence
        │
        ├── atomic filesystem job store (`.repo-ready/jobs`)
        │
        ├── review runner (any public repo)        └── sample runner (executed)
        │     ├── git clone --depth 1 (read-only)        ├── allowlisted process runner (`shell: false`)
        │     └── static analysis only                   ├── GPT-5.6 bounded plan → allowlist enum
        │                                                ├── Docker Compose PostgreSQL
        │                                                └── nonce-verified HTTP health probe
        │
        └── deterministic report engine
              ├── findings derived from signals + observed events
              ├── unified diff generated from the real README
              └── optional GPT-5.6 wording refinement (grounding-checked)
```

Implementation boundaries that matter:

- **Nothing from a cloned repository is executed.** Only the bundled sample enters the runner.
- **Command selection is application code.** Every executable and argument list is fixed and spawned without a shell. The model chooses from an enum of action identifiers, never a command string.
- **The model cannot drop a required step.** `reconcilePlan` re-inserts any action the repository's own evidence proves is necessary and records that it did so.
- **Findings are derived, not written in advance.** Each rule reads typed analysis signals plus observed timeline events and is dropped entirely if its evidence records do not resolve.
- **The patch is generated from the actual README** with a real LCS unified diff, not a canned string.
- **GPT-5.6 may only rewrite wording.** Readiness status, categories, severities, evidence, metrics, and the patch are deterministic. A refined conclusion is rejected if it contradicts the verdict, and the deterministic wording stays visible in the report for comparison.
- **Success requires attribution.** The health check must return HTTP 200 *and* echo the per-run token RepoReady passed to the process it started.
- **Every terminal path produces a report**, including environment failures. An occupied port or an absent Docker daemon is reported as an environment limitation with the documentation review intact.

Key locations:

- `src/lib/analyzer.ts` — bounded analysis of any repository into typed signals
- `src/lib/findings.ts` — evidence-gated finding rules
- `src/lib/patch.ts` + `src/lib/diff.ts` — README rewriting and unified-diff generation
- `src/lib/ai.ts` — GPT-5.6 planning and grounded wording refinement
- `src/lib/command-runner.ts` — allowlisted, sanitized process execution
- `src/lib/sample-runner.ts` — executed verification state machine
- `src/lib/review-runner.ts` — read-only public-repository review
- `src/lib/report-generator.ts` — status, metrics, findings, and patch assembly
- `fixtures/sample-repository` — deterministic executable fixture

## GPT-5.6 and Codex

### How GPT-5.6 is used

GPT-5.6 has two jobs, both on the live path and both constrained by application code:

1. **Bounded recovery planning.** Given typed repository signals, the model returns an ordered list of *action identifiers from a fixed enum* plus a one-sentence rationale. It never emits a command string. RepoReady validates the plan with Zod, discards anything outside the allowlist, normalises dependency order, and re-inserts any action the repository's evidence requires. Both the plan and any enforced correction appear in the timeline.
2. **Report wording.** The model receives the deterministic report — redacted, with evidence details truncated — and may rewrite the conclusion, qualification, and per-finding prose. It cannot touch status, category, severity, evidence, metrics, or the patch, may only reference finding IDs it was given, and its conclusion is rejected outright if it overclaims relative to the verdict (for example, claiming verification on an analysis-only review).

Requests use the OpenAI Responses API with model `gpt-5.6`, low reasoning effort, low text verbosity, strict JSON Schema output, `store: false`, and a bounded timeout with no retry. Any failure — missing credential, HTTP error, timeout, invalid JSON, failed Zod validation, failed grounding check — falls back to the deterministic report and logs a diagnosable warning.

Verify the live integration:

```bash
npm run verify:ai
```

This makes real Responses API calls and fails if GPT-5.6 does not return usable, grounded output. It is a gate, not a mock.

### How Codex was used

Codex was the implementation agent for this build, and the collaboration is recorded in the repository rather than described in the abstract:

- **Planning.** Codex translated `docs/PRODUCT_SPEC.md` into the six-checkpoint plan in `docs/IMPLEMENTATION_PLAN.md`, including time budgets, risky assumptions, and an explicit "never sacrifice this" list. Each checkpoint records completed work, executed evidence, remaining work, and blockers as it went.
- **Implementation.** Codex scaffolded the Next.js application, the Zod contract layer, the fixture with its ten deliberate onboarding defects, the allowlisted runner, the analyzer, the report engine, and the test suites.
- **Verification loops.** Every checkpoint was closed only after Codex ran type checking, linting, unit tests, the Docker integration verification, and the Playwright journey. Checkpoint 6 records a real defect this loop caught: a PostgreSQL connection-reset race in the migration script, fixed with bounded retries scoped to transient errors only.
- **Adversarial review.** A full audit pass (`docs/AUDIT.md`) was run against the finished build and found six blockers, including a false-success path where a foreign process on port 3001 could satisfy the health check, and a report generator whose findings were hardcoded prose. Every item was then fixed and re-verified; the audit and its resolution log are committed as part of the project.
- **Documentation research.** Codex's OpenAI documentation workflow was used to confirm the current Responses API request shape and GPT-5.6 parameters.

Product behaviour remains deterministic and fully testable without Codex or an OpenAI credential at runtime.

## Verification

```bash
npm run preflight     # Node, Docker, Compose, Git, required ports, credential scan
npm run typecheck
npm run lint
npm run test          # unit and contract tests, no network, no Docker
npm run verify:sample # real Docker + PostgreSQL execution, fails unless /health passes
npm run verify:ai     # real GPT-5.6 Responses API calls (needs OPENAI_API_KEY)
npx playwright install chromium
npm run test:e2e
npm run build
```

`verify:sample` and `test:e2e` use real Docker resources and clean them up in `finally` blocks. Unit tests write to a temporary directory, never to the repository's demo history.

The credential scan also runs standalone:

```bash
npm run check:secrets
```

Do not commit `.env`, `.env.local`, API keys, or generated `.repo-ready` job records; all are ignored by Git.

## API and persistence

- `POST /api/jobs` — creates a sample job (analyzed immediately) or queues a public GitHub review.
- `GET /api/jobs/:id` — returns the persisted job plus a `stale` flag for runs whose process disappeared.
- `POST /api/jobs/:id/run` — executes the sample or performs the read-only review. Rejects a second concurrent run with HTTP 409, and allows an explicit retry of a failed or interrupted job.
- `.repo-ready/jobs/*.json` — atomic local job records, pruned to the most recent 100.

The API is local-demo infrastructure: no authentication, no multi-user authorization, no queue.

## Troubleshooting

- **Docker preflight fails:** start Docker Desktop and wait for `docker info` to succeed. Without Docker, RepoReady still produces a full report classified `Environment incompatible`.
- **A required port is occupied:** free `3001`, `55432`, or `3210`. RepoReady detects the collision before starting and reports it as an environment limitation, not a repository defect.
- **Port 3000 is in use:** harmless. It is probed only as negative evidence; RepoReady marks that probe inconclusive and keeps the file-based port finding.
- **The PostgreSQL image is not cached:** the first run pulls `postgres:16-alpine`; later runs complete in well under a minute.
- **Playwright cannot find Chromium:** run `npx playwright install chromium`.
- **A previous interrupted run left resources:** inspect `docker ps -a --filter name=rr_`. Normal runs always execute `docker compose down -v`.
- **AI wording is unchanged:** check the server log for a `RepoReady: GPT-5.6` warning explaining why (missing credential, timeout, or a rejected grounding check). Verification is never blocked by it.

## Limitations and deferred work

- Only the bundled sample is executed. Arbitrary public repositories receive a read-only static review with an explicit `analysis-only` badge; RepoReady never claims their setup works.
- The executed path is allowlisted and sanitized but is not a production container sandbox. PostgreSQL itself runs in Docker.
- Persistence is filesystem-backed and single-process. One verification runs at a time because the runner binds fixed host ports.
- Analysis support targets Node.js repositories; other ecosystems are reported honestly as limited rather than guessed at.
- Private repositories, pull-request creation, SSE/WebSocket streaming, additional language ecosystems, security scanning, historical comparison, and autonomous source repair are not implemented.
