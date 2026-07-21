# RepoReady MVP — One-Day Implementation Plan

## Summary

Deliver a polished Next.js application whose canonical path analyzes, executes, diagnoses, repairs, verifies, and reports on a bundled deterministic Node.js sample repository.

Optimize for one reliable demonstration:

- The sample repository is copied into a temporary per-job workspace.
- Commands are selected by application code from an explicit allowlist and executed with bounded resources.
- PostgreSQL runs through Docker Compose.
- Filesystem-backed job records survive result-page refreshes.
- Deterministic analysis and reporting always work.
- GPT-5.6 optionally improves wording through the Responses API; invalid, unavailable, or timed-out AI output falls back without blocking the run.
- Arbitrary GitHub URLs are accepted and validated but return an honest `execution-unsupported` result in this MVP.

Avoid queues, WebSockets, SQLite, authentication, generalized execution planning, and broad repository compatibility.

## Checkpoint Progress Log

### Checkpoint 1 — Complete (2026-07-21)

Completed work:

- Scaffolded Next.js 16 App Router with strict TypeScript, React 19, Tailwind CSS 4, Zod, ESLint 9, Vitest, and Playwright configuration.
- Added a polished responsive landing page, the required product copy, public GitHub URL input, deterministic sample action, loading/error/not-found states, and an explicit supported-stack note.
- Added Zod-first source, analysis, evidence, timeline, finding, metrics, report, and job schemas.
- Added atomic filesystem-backed job persistence under gitignored `.repo-ready/jobs`, plus create/read route handlers and consistent validation errors.
- Sample submissions create a persisted analyzed placeholder; arbitrary valid public GitHub submissions are honestly marked `unsupported`; malformed URLs are rejected.

Executed evidence:

- `npm ci` — passed (524 packages installed; exit 0).
- `npm run typecheck` — passed.
- `npm run lint` — passed with zero warnings.
- `npm run test` — passed: 2 files, 7 tests.
- `npm run dev -- --hostname 127.0.0.1 --port 3210` — server ready on Next.js 16.2.10.
- HTTP exercise — landing 200 and expected headline present; sample status `analyzed`; persisted reload status `analyzed`; valid GitHub status `unsupported`; malformed URL status 400.

Remaining work:

- Replace the sample placeholder with the real fixture analysis in Checkpoint 2.
- Add the controlled runner, report generation, final UI, browser smoke test, and packaging in later checkpoints.

Blockers / limitations:

- The in-app preview webview did not attach during an optional visual check. Route behavior was exercised over HTTP; visual browser verification remains part of the Playwright checkpoint and is not a product blocker.

### Checkpoint 2 — Complete (2026-07-21)

Completed work:

- Added the bundled `repoready-sample` fixture with a valid Node 20 HTTP application, locked `pg` dependency, PostgreSQL 16 Compose service, `.env.example`, real migration, port 3001 health endpoint, and optional `OPENAI_API_KEY` feature.
- Preserved every intended onboarding defect: no README Node version, no environment-copy step, no Compose startup, no migration command, and README port 3000 versus source port 3001.
- Added a fixed-allowlist, 512 KiB-per-file analyzer for README, package metadata, lockfiles, environment examples, Compose, source references, migrations, ports, and health paths.
- Every analysis fact now has `documented`, `inferred`, or `missing` provenance and resolves to concrete file evidence.
- Sample job creation now runs and persists the real analysis; the job page renders provenance totals, 15 fact cards, source evidence, and the inspected-file list.

Executed evidence:

- `npm run typecheck` — passed.
- `npm run lint` — passed with zero warnings.
- `npm run test` — passed: 3 files, 13 tests.
- Analyzer unit coverage asserts npm detection, runtime inference, environment-variable discovery, optional-key handling, port disagreement, missing Compose/migration documentation, provenance, and evidence resolution.
- HTTP workflow exercise — sample status `analyzed`; 8 files inspected; 15 facts and 15 evidence records persisted; runtime `Node.js >=20` inferred; database setup missing; port mismatch `README 3000, source 3001`; analysis page returned 200 and rendered the analysis heading.

Remaining work:

- Execute the fixture in a unique temporary workspace, recover with the bounded state machine, and verify `/health` in Checkpoint 3.
- Convert real events to findings, metrics, patch, and the final report in Checkpoint 4.

Blockers / limitations:

- The machine-level npm configuration forces Linux optional packages on Windows. The compatible Windows Vitest native binding was installed explicitly for local verification; this is an environment configuration issue to detect in preflight and does not affect a normal checkout.

### Checkpoint 3 — Complete (2026-07-21)

Completed work:

- Added unique temporary workspaces under the OS temp directory, fixture copying, fixed sample validation, and safe recursive cleanup constrained to the RepoReady temp root.
- Added an explicit command allowlist with executable-plus-argument spawning, `shell: false`, sanitized environment variables, timeouts, 32 KiB output bounds, and secret/database-password redaction.
- Implemented the persisted sample state machine: locked install; expected missing-`DATABASE_URL` failure; `.env.example` recovery; declared PostgreSQL-only Compose startup; real migration; application retry; failed port-3000 probe; successful port-3001 `/health`; optional-key classification; cleanup.
- Added a duplicate-run guard, persisted status transitions, polling-compatible job APIs, live timeline UI, environment failure states, and retry guidance.
- Added a dedicated `verify:sample` integration command that fails unless the real sample health endpoint responds successfully.

Executed evidence:

- `docker info --format '{{.ServerVersion}}'` — Docker Engine 29.1.3 available.
- `docker compose version` — Compose v2.40.3-desktop.1 available.
- `npm run typecheck` — passed.
- `npm run lint` — passed with zero warnings.
- `npm run test` — passed: 4 files, 14 tests, including command-output redaction.
- `npm run verify:sample` — passed: 1 integration test in 96.34 seconds on the first image pull.
- Persisted integration evidence — 11 ordered events; initial startup exit 1 classified `documentation-gap`; Compose and migration exit 0; `/health` returned HTTP 200 with `{"status":"ok","database":"connected","aiFeature":"optional-key-missing"}`; optional key classified `expected-prerequisite`; cleanup exit 0.
- HTTP API exercise — `POST /api/jobs/:id/run` completed a fresh sample in about 16 seconds after caching; returned 11 events with passed health verification; refreshed GET and job page retained the completed timeline.
- Cleanup check — zero `rr_` containers, zero `rr_` volumes, and no listeners on ports 3001 or 55432 after completion.

Remaining work:

- Derive schema-valid findings, report metrics, and a README patch from these observed events in Checkpoint 4.
- Add the complete report presentation and browser smoke assertions in Checkpoint 5.

Blockers / limitations:

- No Docker blocker occurred, so the real PostgreSQL path is the verified canonical path and no simulated database fallback was added.

### Checkpoint 4 — Complete (2026-07-21)

Completed work:

- Added deterministic mappings for every finding category and the six canonical sample findings: Node version, environment setup, Compose startup, migration, port mismatch, and optional AI credential.
- Enforced evidence on every finding with Zod and actual job-evidence ID lookup; report generation throws if a required evidence record is missing or if the health check did not pass.
- Derived startup time, command counts, failures, interventions, prerequisites, manual decisions, verified services, and passing checks from timeline events.
- Added a valid unified README diff for Node 20, `.env` setup, PostgreSQL, migration, port 3001, `/health`, and the optional key.
- Added the full persisted result presentation: conclusion, readiness status, metrics, prerequisite table, findings with technical evidence, and a copyable patch.
- Added an opt-in GPT-5.6 Responses API enhancer using model alias `gpt-5.6`, low reasoning effort, low verbosity, strict JSON Schema, six-second timeout, no retry, `store: false`, evidence-ID validation, and deterministic fallback. It may improve wording only; status, categories, severity, evidence, metrics, and patch remain deterministic.
- Added the official OpenAI developer-docs MCP source to Codex configuration. A Codex restart is required before that source becomes callable; implementation guidance was therefore verified against official OpenAI developer pages in this run.

Executed evidence:

- `npm run typecheck` — passed.
- `npm run lint` — passed with zero warnings.
- `npm run test` — passed: 7 files, 29 tests.
- Classification tests cover all seven specification categories.
- Report tests cover evidence enforcement, derived metrics, canonical findings, all required patch contents, and `git apply --check` against the sample README.
- AI tests cover no-key fallback, invalid JSON, API timeout, strict GPT-5.6 request shape, secret redaction, and preservation of evidence and metrics.
- `npm run verify:sample` — passed after report integration: 1 Docker integration test in 6.91 seconds with 6 persisted findings and the README patch.
- HTTP report exercise — completed status; `Documentation gap`; 6/6 findings evidence-backed; patch contains the health command; refreshed result page returned 200 and retained the conclusion and patch.

Remaining work:

- Add browser-level assertions for progressive timeline order, health, optional-key handling, metrics, patch visibility/copying, and refresh persistence in Checkpoint 5.
- Complete packaging, preflight, README, and the full release gate in Checkpoint 6.

Blockers / limitations:

- No OpenAI API credential is configured, so a live GPT-5.6 request was not executed. The optional integration is request-shape tested and all credential/API failure modes preserve the verified deterministic report.

### Checkpoint 5 — Complete (2026-07-21)

Completed work:

- Completed the responsive landing, analysis, execution, result, evidence, and patch journey with honest running, failed, unsupported, and completed states.
- Added progressive persisted polling, the exact 11-step timeline, bounded expandable output, recovery classifications, action-copy controls, and refresh restoration.
- Added a report-first result experience with the readiness conclusion, blocked-before versus healthy-after comparison, measured metrics, required-versus-optional prerequisites, six evidence-backed findings, technical evidence, and copyable README patch.
- Added stable accessibility labels and test IDs for the critical flow, plus a status-header correction so completed jobs display `Verification complete` rather than `Analysis ready`.
- Added a Chromium Playwright smoke test covering sample selection through real Docker/PostgreSQL recovery, successful health verification, optional-key classification, report metrics, patch visibility and copying, and persisted reload.

Executed evidence:

- `npm run typecheck` — passed.
- `npm run lint` — passed with zero warnings.
- `npm run test` — passed: 7 files, 29 tests.
- `npm run test:e2e` — passed: 1 Chromium test in 18.9 seconds; the application workflow itself completed in 16.6 seconds.
- Browser assertions verified all 11 timeline actions in order, successful `/health`, the expected-prerequisite optional key, before/after outcomes, metrics, patch visibility, copy feedback, and completed-report persistence after reload.
- Playwright viewport review at 1440 × 1000 confirmed the report hierarchy, spacing, status colors, metric labels, and readable technical output without layout overlap.

Remaining work:

- Add preflight and secret-scan commands, safe environment defaults, the single-command demo entry point, full README, and packaging guidance in Checkpoint 6.
- Run the complete release gate from a dependency-clean state.

Blockers / limitations:

- The optional in-app browser webview did not attach, so the visual review used the same installed Chromium runtime as the Playwright acceptance test. This does not affect the product workflow.

### Checkpoint 6 — Complete (2026-07-21)

Completed work:

- Added `npm run preflight` checks for Node 20.9+, Docker daemon availability, Compose v2, ports 3001 and 55432, repository credential leakage, and a mismatched global npm platform configuration.
- Added the independent `npm run check:secrets` scan for committed and untracked OpenAI/GitHub-style tokens and non-placeholder `OPENAI_API_KEY` assignments.
- Added a safe root `.env.example` with deterministic AI-off defaults and kept all real environment files and runtime job records ignored.
- Added `npm run demo` as the single post-install command; exercised it through preflight, Next.js readiness on port 3210, and an HTTP 200 landing response.
- Added the complete README covering prerequisites, installation, supported platforms, exact demo flow, architecture and safety boundaries, persistence, API, tests, GPT-5.6, Codex usage, troubleshooting, cleanup, limitations, and deferred work.
- Preserved source packaging as the judgeable delivery form: the lockfile, fixture, scripts, preflight, one-command launcher, and all verification commands are included without requiring a hosted Docker socket or reconstructed architecture.
- Hardened the fixture migration with five bounded retries for only transient PostgreSQL startup/reset errors after one clean release run exposed a connection-reset race. Non-transient migration failures still fail immediately.

Executed evidence:

- Clean `$env:npm_config_os='win32'; $env:npm_config_cpu='x64'; npm ci --no-audit --no-fund` — passed: 406 packages installed from the lockfile; process exit 0. The process-local override compensates for this machine's unrelated user-level `npm os=linux` setting.
- `npm run preflight` — passed Node v20.19.1, Docker Engine 29.1.3, Compose v2.40.3, both required ports, and the credential scan; it also emitted the intended npm-platform warning.
- `npm run demo` — passed preflight, started Next.js 16.2.10 at `127.0.0.1:3210`, and served the expected landing headline with HTTP 200.
- `npm run typecheck` — passed after the clean install.
- `npm run lint` — passed after the clean install with zero warnings.
- `npm run test` — passed after the clean install: 7 files, 29 tests.
- `npm run verify:sample` — passed after migration hardening: 1 real Docker/PostgreSQL integration test in 24.61 seconds.
- `npm run test:e2e` — passed after the clean install: 1 Chromium test; verified workflow 20.2 seconds, 1.8 minutes total including cold Next compilation.
- `npm run build` — passed: optimized Next.js production routes compiled, typechecked, and generated successfully.
- `npm run check:secrets` — passed with no committed or untracked credential values detected.
- Post-release cleanup audit — zero `rr_` containers, zero `rr_` volumes, and zero listeners on ports 3001 and 55432.

Remaining work:

- No P0 acceptance work remains. The bundled sample is runnable and verified from analysis through evidence-backed report and patch.

Blockers / limitations:

- This host's user-level npm configuration incorrectly targets Linux; preflight reports it, README provides a process-local remedy, and the release install passed with that remedy. No platform-specific setting was committed.
- `next build` reports an informational Turbopack file-tracing warning because server routes intentionally resolve the runtime fixture and filesystem job directory from the packaged source tree. The optimized build completes with exit 0; hosted standalone packaging is explicitly outside the local-Docker MVP scope.
- A live GPT-5.6 request remains unexecuted because no credential is configured. The optional provider is schema/request tested and cannot block or alter the deterministic verified result.

## Critical End-to-End Path

1. User selects **Try sample repository** on the landing page.
2. `POST /api/jobs` creates a job, copies the sample fixture, analyzes repository files, and persists the analysis.
3. The analysis view distinguishes documented, inferred, and missing facts.
4. `POST /api/jobs/:id/run` starts a synchronous, allowlisted runner while the UI polls `GET /api/jobs/:id`.
5. The timeline records:
   - Node 20 inferred but undocumented;
   - initial failure from missing `DATABASE_URL`;
   - `.env.example` copied;
   - PostgreSQL detected and started with Compose;
   - omitted migration detected and run;
   - documented port 3000 failing;
   - inferred port 3001 succeeding;
   - `OPENAI_API_KEY` classified as optional.
6. `GET /health` on port 3001 passes before success is claimed.
7. Deterministic findings, metrics, evidence, and a README diff are persisted.
8. The result page renders the conclusion, timeline, prerequisites, findings, patch, and technical evidence; refreshing the page preserves the report.

## Interfaces and Architecture

- Use Next.js App Router, strict TypeScript, Tailwind CSS, Zod, Vitest, and Playwright.
- Define Zod-first types for:
  - `RepositorySource`, `RepositoryAnalysis`, and provenance (`documented | inferred | missing`);
  - `Job`, `JobStatus`, `TimelineEvent`, `Evidence`, `Finding`, `ReadinessReport`, and metrics;
  - AI enhancement input/output referencing existing evidence IDs.
- API contract:
  - `POST /api/jobs` accepts `{source: {kind: "sample"} | {kind: "github", url: string}}`.
  - `GET /api/jobs/:id` returns the validated persisted job.
  - `POST /api/jobs/:id/run` executes one job and rejects duplicate or invalid state transitions.
- Store jobs as atomically written JSON under a gitignored application-data directory. Temporary workspaces are deleted in `finally`; reports remain.
- Execute commands using executable-plus-argument arrays with `shell: false`, timeouts, output limits, redaction, and a fixed allowlist. Model output can never add commands.
- Use the OpenAI Responses API with model `gpt-5.6`, low reasoning effort, structured output, a short timeout, and no retry on the demo path. Validate with Zod and require evidence-ID references; otherwise retain the deterministic report. This follows current [GPT-5.6 model guidance](https://developers.openai.com/api/docs/guides/latest-model).

## Checkpoints

### 1. Runnable Application Foundation — 45 minutes

- Scaffold the Next.js application, strict TypeScript, Tailwind, linting, Vitest, and Playwright.
- Add the developer-tool visual shell, landing-page copy, GitHub URL validation, sample button, and supported-stack note.
- Establish Zod schemas, filesystem job storage, route error handling, and empty/loading/unsupported states.
- GitHub sources outside the sample produce an explicit unsupported job rather than being silently treated as successful.

Runnable improvement: the landing page starts locally, creates and reloads a persisted placeholder job, and rejects malformed URLs.

Verification:

```powershell
npm ci
npm run typecheck
npm run lint
npm run test
npm run dev
```

### 2. Deterministic Sample and Static Analysis — 75 minutes

- Add a fixture containing:
  - a valid Node 20 application;
  - PostgreSQL Compose service;
  - `.env.example` with `DATABASE_URL`;
  - omitted database startup and migration documentation;
  - README port 3000 versus application port 3001;
  - optional `OPENAI_API_KEY`;
  - health endpoint independent of the optional AI feature.
- Build a bounded analyzer for README, `package.json`, lockfiles, environment examples, Compose, migration locations, scripts, ports, health paths, and `process.env` references.
- Attach source paths and excerpts to every extracted fact and label each as documented, inferred, or missing.
- Render the real fixture analysis in the job view.

Testable improvement: selecting the sample produces the expected analysis without executing commands.

Verification:

```powershell
npm run typecheck
npm run lint
npm run test
npm run dev
```

Unit cases must cover package-manager detection, runtime inference, environment-variable discovery, port disagreement, optional-key detection, and provenance.

### 3. Controlled Runner and Verified Recovery — 2 hours

- Copy the fixture to a unique temporary workspace before mutation.
- Implement a fixed sample state machine:
  1. install locked dependencies;
  2. attempt documented startup;
  3. capture the missing `DATABASE_URL` failure;
  4. copy `.env.example`;
  5. detect and start only the declared PostgreSQL service;
  6. detect and run the existing migration script;
  7. restart the application;
  8. probe documented port 3000;
  9. probe inferred port 3001 and `/health`.
- Record every attempt and recovery as an ordered timeline event containing elapsed time, status, bounded output, exit code, classification, and evidence.
- Use a unique Compose project name, one active run per job, process cleanup, and `docker compose down -v` in `finally`.
- Treat unavailable Docker, occupied ports, timeouts, or cleanup failures as environment findings—not repository defects.

Runnable improvement: a CLI verification command executes the real sample workflow and exits successfully only after the health check passes.

Verification:

```powershell
docker info
npm run test
npm run verify:sample
```

### 4. Evidence-Backed Diagnosis, Report, and Patch — 75 minutes

- Convert observed events into deterministic findings using the specification’s exact category and severity enums.
- Reject findings without at least one command, file, process, or network evidence record.
- Produce these canonical sample conclusions:
  - undocumented Node version: documentation gap;
  - missing environment setup: documentation gap;
  - omitted Compose startup: documentation gap;
  - omitted migration: documentation gap;
  - incorrect documented port: documentation gap;
  - optional AI key: expected prerequisite, non-blocking.
- Set overall status to `Documentation gap` with the conclusion “Core application verified after onboarding corrections.”
- Derive metrics from actual events rather than hardcoding counts.
- Generate an evidence-backed README diff covering Node version, environment setup, PostgreSQL, migrations, port 3001, health verification, and the optional AI key.
- Add the optional GPT-5.6 enhancement provider; never expose secret values or replace valid deterministic output with invalid AI output.

Testable improvement: one completed run yields a persisted, schema-valid report and copyable Markdown diff.

Verification:

```powershell
npm run typecheck
npm run lint
npm run test
npm run verify:sample
```

Tests must cover each classification, evidence enforcement, metric derivation, patch contents, secret redaction, invalid AI JSON, API timeout, and no-key fallback.

### 5. Polished Two-Minute User Journey — 90 minutes

- Complete the responsive landing, analysis, running, result, and patch experiences.
- Poll persisted job state during execution and progressively reveal timeline events; do not add SSE or WebSockets.
- Include executive summary, readiness status, before/after metrics, prerequisites, findings, technical evidence, collapsible logs, and copy controls.
- Add restrained status colors, accessible labels, monospace output, subtle timeline motion, error boundaries, retry guidance, and meaningful failure/unsupported states.
- Ensure refresh restores analysis, running state, or the completed report as appropriate.
- Add the Playwright smoke test for sample selection through verified result and refresh.

Runnable improvement: the complete canonical demo works through the browser in under two minutes.

Verification:

```powershell
npm run dev
npm run test:e2e
```

The smoke test must assert timeline order, health success, optional-key classification, README patch visibility, metrics, and result persistence after reload.

### 6. Packaging, Documentation, and Release Gate — 75 minutes

- Add a preflight command that checks Node 20+, Docker daemon availability, Compose, required ports, and absence of `OPENAI_API_KEY` leakage.
- Provide a single documented local demo command after dependency installation.
- Document installation, architecture, supported platforms, deterministic sample flow, limitations, GPT-5.6’s optional role, Codex usage, troubleshooting, and cleanup.
- Add `.env.example`, safe defaults, `.gitignore` entries, and a no-secrets scan.
- Run the full release gate from a clean checkout and rehearse the recorded flow.

Runnable improvement: judges can install and run the packaged source without reconstructing the architecture.

Final verification:

```powershell
npm ci
npm run preflight
npm run typecheck
npm run lint
npm run test
npm run verify:sample
npm run test:e2e
npm run build
git status --short
```

Release is blocked unless the sample health check passes and all P0 journey assertions succeed.

## Risky Assumptions and Mitigations

- **Docker is present and running:** verified on the planning machine; preflight and an environment-incompatible result handle other machines.
- **PostgreSQL image or npm packages can be downloaded:** lock dependency versions and pre-pull/cache the demo image before judging.
- **Ports are available:** preflight checks them and reports collisions as environment limitations.
- **Windows process cleanup is reliable:** use argument-array spawning, explicit child-process termination, Compose project isolation, and cleanup in `finally`.
- **Long-running route handlers remain alive locally:** package for a persistent local Node process, not serverless deployment; persist every event during execution.
- **GPT credentials and latency are unpredictable:** GPT is optional, time-bounded, schema-validated, and never on the success-critical path.
- **Filesystem persistence is single-process only:** acceptable for the one-day demo; atomic writes prevent partial job files.

## Features Explicitly Deferred

- Cloning or executing arbitrary public repositories; non-sample URLs receive an honest unsupported result.
- Private repository authentication and GitHub pull-request creation.
- General model-generated execution plans or unrestricted commands.
- Production multi-tenant sandboxing, hosted runners, queues, resumable workers, authentication, and database-backed concurrency.
- True streaming through SSE or WebSockets.
- Kubernetes, GPUs, cloud accounts, VPNs, private registries, and private infrastructure.
- Additional language ecosystems, historical comparisons, screenshot drift, security scanning, and autonomous source repair.
- Production deployment that requires exposing Docker control to a hosted or containerized web service.

## Acceptance Defaults

- The bundled sample is the only supported executable repository for the MVP.
- A controlled allowlisted runner satisfies the acceptance criterion when full container isolation is impractical; PostgreSQL itself remains Docker-based.
- Result persistence means refresh and local process restart retain completed reports, not distributed durability.
- The canonical demo is successful only when the real health endpoint returns a successful response.
- If time slips, cut AI wording enhancement first, then arbitrary-URL metadata enrichment; never cut the verified sample, evidence, patch, persistence, or Playwright journey.
