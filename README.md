# RepoReady

RepoReady is an AI developer-onboarding verifier. It inspects a repository's setup guidance, attempts the documented workflow in a controlled runner, recovers only through fixed allowlisted actions, verifies the real health endpoint, and produces an evidence-backed readiness report and README patch.

The MVP deliberately optimizes for one deterministic path: the bundled Node.js/PostgreSQL sample. Public GitHub URLs can be submitted and validated, but arbitrary repositories are reported as unsupported and are never executed.

## Prerequisites

- Node.js 20.9 or newer (Node 20 LTS or newer is recommended)
- npm 10 or newer
- Docker Engine or Docker Desktop with the Compose v2 plugin
- Ports `3001` and `55432` available for the temporary sample application and PostgreSQL service

The verified development platform is Windows 11 with Docker Desktop. The source also uses cross-platform Node process APIs and Docker Compose and is intended to work on current macOS and Linux hosts with the prerequisites above. A hosted/serverless deployment is not supported because the verified workflow requires a persistent local process and Docker access.

## Install and run

```bash
npm ci
npm run demo
```

`npm run demo` performs preflight checks and starts RepoReady at [http://127.0.0.1:3210](http://127.0.0.1:3210). No credential is needed for the canonical workflow.

To rehearse the two-minute demo:

1. Open RepoReady and choose **Try sample repository**.
2. Review the documented, inferred, and missing setup facts.
3. Select **Start onboarding verification**.
4. Watch the ordered timeline expose the missing environment step, omitted PostgreSQL and migration steps, and incorrect documented port.
5. Confirm that `/health` succeeds on port 3001 and that the optional AI key remains non-blocking.
6. Review the readiness conclusion, before/after metrics, evidence-backed findings, and suggested README patch.
7. Refresh the page to demonstrate that the completed report persists.

The runner creates a unique temporary copy, uses a unique Compose project, and cleans up its process, container, network, volume, and workspace when the run ends.

## What the sample proves

The bundled fixture is a real Node 20 service backed by PostgreSQL 16. Its README intentionally omits required onboarding details and incorrectly says the app uses port 3000. RepoReady:

- discovers repository evidence without inventing facts;
- attempts the incomplete documented startup and captures the expected failure;
- applies only fixed setup actions for `.env`, the declared Compose service, and the existing migration script;
- verifies that port 3000 fails and port 3001 succeeds;
- requires a real HTTP 200 from `/health` with a live database connection before claiming success;
- distinguishes the optional `OPENAI_API_KEY` from required setup defects;
- generates a valid unified diff that corrects the sample README.

The expected final conclusion is **Documentation gap — Core application verified after onboarding corrections.**

## Architecture

```text
Next.js UI and job API
        │
        ├── bounded static analyzer ──> evidence-backed repository facts
        │
        ├── atomic filesystem job store (`.repo-ready/jobs`)
        │
        └── fixed sample state machine
                ├── allowlisted process runner (`shell: false`)
                ├── temporary fixture workspace
                ├── Docker Compose PostgreSQL
                └── HTTP health probe
                         │
                         └── deterministic report + README diff
                                  └── optional GPT-5.6 wording refinement
```

Important implementation boundaries:

- Analysis reads only a fixed file allowlist with a 512 KiB per-file limit.
- Command selection is application code, not model output. Every executable and argument list is fixed and spawned without a shell.
- Execution output is time-bounded, size-bounded, sanitized, redacted, and persisted as evidence.
- Every finding must reference real file, command, process, or network evidence and pass Zod validation.
- Job records are written atomically to the local filesystem so result-page refreshes and local server restarts retain them.
- The browser polls persisted state; there is no SSE, WebSocket, or fake terminal stream.
- The deterministic report is authoritative. AI cannot change readiness, classifications, severity, evidence, metrics, or the patch.

Key locations:

- `src/lib/analyzer.ts` — bounded repository analysis
- `src/lib/command-runner.ts` — allowlisted, sanitized process execution
- `src/lib/sample-runner.ts` — deterministic recovery and verification state machine
- `src/lib/report-generator.ts` — classifications, metrics, findings, and patch
- `src/lib/ai-enhancement.ts` — optional GPT-5.6 wording refinement
- `src/lib/schemas.ts` — shared Zod contracts
- `fixtures/sample-repository` — deterministic executable fixture
- `e2e/sample-workflow.spec.ts` — critical browser acceptance journey

## GPT-5.6 and Codex

GPT-5.6 is optional and never sits on the success-critical path. To enable report-wording refinement, copy `.env.example` to `.env.local`, set `REPOREADY_ENABLE_AI=true`, and add `OPENAI_API_KEY` locally. RepoReady uses the OpenAI Responses API with model alias `gpt-5.6`, low reasoning effort, low text verbosity, strict JSON Schema output, `store: false`, a six-second timeout, and no demo-path retry. Only a sanitized deterministic report is sent; credential values and raw environment variables are not included. Missing credentials, timeouts, HTTP failures, invalid JSON, or failed validation retain the original report.

The optional integration follows current official [GPT-5.6 model guidance](https://developers.openai.com/api/docs/guides/latest-model) and the [GPT-5.6 Sol model reference](https://developers.openai.com/api/docs/models/gpt-5.6-sol).

Codex was used as the implementation agent for this hackathon build: it translated `docs/PRODUCT_SPEC.md` into the checkpoint plan, scaffolded the application and fixture, implemented the bounded runner and tests, and repeatedly executed the type, lint, unit, integration, browser, and build gates. Its OpenAI documentation workflow was also used to confirm the current Responses API and GPT-5.6 request shape. Product behavior remains deterministic and testable without Codex or an OpenAI credential at runtime.

## Verification

Run the local environment check first:

```bash
npm run preflight
```

It verifies Node, Docker, Compose, required ports, and the repository credential scan. Then run the release checks:

```bash
npm run typecheck
npm run lint
npm run test
npm run verify:sample
npx playwright install chromium
npm run test:e2e
npm run build
```

`verify:sample` and `test:e2e` use real Docker/PostgreSQL resources and fail if the health check does not pass. Both commands clean up their isolated resources in `finally` blocks.

The credential scan can also be run independently:

```bash
npm run check:secrets
```

Do not commit `.env`, `.env.local`, API keys, or generated `.repo-ready` job records; all are ignored by Git. `.env.example` contains only safe empty defaults.

## API and persistence

- `POST /api/jobs` creates a sample job or validates an unsupported public GitHub URL.
- `GET /api/jobs/:id` returns the persisted job, analysis, timeline, evidence, and report.
- `POST /api/jobs/:id/run` executes the supported sample once and returns its completed state.
- `.repo-ready/jobs/*.json` stores atomic local job records. Delete this directory only when you intentionally want to clear local demo history.

The API is local-demo infrastructure: it has no authentication, multi-user authorization, queue, or distributed locking.

## Troubleshooting

- **Docker preflight fails:** start Docker Desktop or the Docker daemon and wait for `docker info` to succeed.
- **A required port is occupied:** stop the process using `3001` or `55432`, then rerun `npm run preflight`. RepoReady reports the collision as an environment limitation rather than a repository defect.
- **The PostgreSQL image is not cached:** the first run may take longer while Docker downloads `postgres:16-alpine`; later runs are normally well under two minutes.
- **Playwright cannot find Chromium:** run `npx playwright install chromium`.
- **npm installs a native package for the wrong OS:** remove any incorrect global `os`/`cpu` npm override, or perform a one-off install with `npm ci --os=<platform> --cpu=<architecture>`. The preflight warns when it detects a mismatched npm OS setting.
- **A previous interrupted run left resources:** inspect `docker ps -a --filter name=rr_`. Normal runs automatically execute `docker compose down -v` and terminate the sample process.
- **AI wording is unchanged:** this is expected unless both opt-in environment values are set and the API response passes strict validation. It never blocks verification.

## Limitations and deferred work

This is intentionally a one-day, deterministic MVP:

- Only the bundled sample repository can be executed. Public GitHub URLs receive an explicit unsupported result; there is no arbitrary cloning or execution.
- The host process is controlled and allowlisted but is not a production-grade container sandbox. PostgreSQL itself runs in Docker.
- Persistence is filesystem-backed and single-process; there is no authentication, queue, database, multi-tenant isolation, or distributed recovery.
- A long-running local Next.js process is required. Serverless hosting and exposing a Docker socket to a hosted service are out of scope.
- Private repositories, pull-request creation, live SSE/WebSocket logs, additional language ecosystems, advanced security scanning, historical comparison, and autonomous source repair are not implemented.
- The real GPT-5.6 enhancer is implemented and schema-tested but the deterministic report remains the supported default because credentials and network latency cannot be assumed during judging.

These boundaries preserve the complete acceptance path without adding P2 features or pretending unsupported repositories were verified.
