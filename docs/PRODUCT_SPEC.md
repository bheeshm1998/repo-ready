# RepoReady Product Specification

## 1. Product summary

RepoReady is an AI-powered developer-onboarding verifier.

A user submits a public GitHub repository. RepoReady examines the repository's setup documentation and project configuration, attempts the documented setup inside an isolated environment, records what happens, classifies setup obstacles, and produces an evidence-backed onboarding report.

RepoReady does not classify every missing dependency as a broken repository. It distinguishes expected prerequisites, documentation gaps, environment limitations, permissions, external credentials, and genuine setup defects.

## 2. One-line pitch

RepoReady proves whether a new developer can configure and run an unfamiliar repository using only the onboarding information committed to it.

## 3. Target user

The MVP targets:

* open-source maintainers;
* small engineering teams;
* developer-tool teams;
* maintainers who repeatedly answer repository setup questions.

## 4. Core user problem

Repository setup documentation frequently assumes knowledge or machine state that a new developer does not have.

Typical problems include:

* undocumented runtime versions;
* missing environment-variable instructions;
* undocumented databases or services;
* migration commands that are omitted;
* incorrect ports;
* stale commands;
* unclear success criteria;
* external requirements presented as unexplained failures.

Static README linters cannot reliably detect these problems because they do not execute the documented workflow.

## 5. Product principles

### 5.1 Evidence before claims

Every reported problem must include at least one concrete piece of evidence:

* command output;
* exit code;
* repository file path;
* configuration value;
* detected process;
* open port;
* HTTP response;
* missing file or variable.

RepoReady must not generate unsupported claims.

### 5.2 Prerequisites are not automatically defects

A GPU, API key, database, private registry, VPN, or cloud account may be a legitimate requirement.

RepoReady must evaluate whether the requirement is:

* expected and documented;
* expected but undocumented;
* unavailable in the current environment;
* permission-bound;
* optional;
* a genuine defect.

### 5.3 Explain the path to success

For every actionable obstacle, RepoReady should state:

1. what happened;
2. why it happened;
3. what repository evidence supports the diagnosis;
4. what action should be taken;
5. how the user can verify the action;
6. what permanent repository change is recommended.

### 5.4 Verify meaningful success

A process starting is not sufficient.

The MVP should verify success using one or more of:

* expected port is listening;
* health endpoint returns a successful response;
* configured smoke test passes;
* expected page responds;
* setup command exits successfully.

## 6. MVP scope

### 6.1 Supported repository type

The MVP primarily supports public Node.js repositories using:

* npm or pnpm;
* a standard package.json;
* README-based setup instructions;
* optional Docker Compose services;
* optional environment variables;
* an HTTP-based development server.

Other repositories may be analysed, but RepoReady must state that execution support is limited.

### 6.2 Core capabilities

The MVP must provide:

1. GitHub repository URL input.
2. Repository cloning.
3. Static repository analysis.
4. Setup-instruction extraction.
5. Isolated command execution.
6. Execution timeline.
7. Obstacle classification.
8. Evidence-backed remediation.
9. Readiness summary.
10. Suggested README patch.
11. A deterministic sample repository.
12. A polished demo flow.

### 6.3 Explicit exclusions

The MVP will not provide:

* private repository authentication;
* Kubernetes provisioning;
* GPU provisioning;
* cloud-account provisioning;
* access to private company infrastructure;
* unrestricted arbitrary command execution;
* automated pull-request creation;
* complete support for every programming language;
* production-grade multi-tenant sandbox security;
* screenshot drift analysis;
* autonomous source-code repair.

## 7. User flow

### Step 1: Landing page

The landing page contains:

* RepoReady logo and name;
* one-sentence explanation;
* public GitHub repository URL field;
* “Run onboarding check” button;
* “Try sample repository” button;
* brief supported-stack note.

Primary headline:

“Can a new developer actually run your repository?”

Supporting text:

“RepoReady follows your onboarding instructions in a clean environment, diagnoses setup obstacles, and shows exactly how to fix them.”

### Step 2: Repository analysis

After submission, show an analysis screen with detected information:

* repository name;
* primary language;
* framework;
* package manager;
* runtime requirement;
* documented setup commands;
* services;
* environment variables;
* likely application port;
* available health or test commands.

The interface should visibly distinguish:

* documented facts;
* inferred facts;
* missing information.

### Step 3: Execution

RepoReady creates an isolated execution job and shows a live or simulated-live timeline.

Each timeline event contains:

* timestamp or elapsed time;
* command or action;
* status;
* concise output;
* classification when relevant;
* repository evidence.

Example:

“00:42 — npm run dev”

“Blocked: DATABASE_URL is missing.”

“Evidence: src/lib/database.ts reads DATABASE_URL. The README does not document it.”

### Step 4: Diagnosis and recovery

The execution engine may perform only bounded recovery actions for the MVP:

* infer Node.js version;
* install dependencies;
* copy `.env.example` to `.env`;
* start services already defined in docker-compose.yml;
* run an existing migration script;
* retry the application;
* probe likely ports;
* call an existing health endpoint.

Every recovery action must be displayed in the timeline.

The system must not silently invent infrastructure or secrets.

### Step 5: Results

The result page includes:

* readiness status;
* summary statement;
* time to verified startup;
* number of manual decisions;
* obstacle count by category;
* setup timeline;
* prerequisite table;
* detailed findings;
* suggested README patch;
* execution evidence.

### Step 6: Patch view

Show a Markdown diff containing only evidence-backed documentation improvements.

The user can copy the patch.

The MVP does not need to create a GitHub pull request.

## 8. Readiness statuses

### Ready

The documented workflow reaches the verified success condition without undocumented intervention.

### Ready with prerequisites

The repository works after clearly documented external or user-provided requirements are supplied.

Examples:

* API key;
* GPU;
* database credentials;
* VPN;
* private registry authentication.

### Action required

The repository can likely work, but a developer must perform one or more clearly identified actions.

### Documentation gap

A legitimate required step or prerequisite is absent, ambiguous, or incorrect in the onboarding documentation.

### Environment incompatible

The current runner cannot provide a required platform, hardware capability, or organizational resource.

This is not automatically a repository defect.

### Setup defect

A documented command, script, configuration, dependency, or ordering assumption is incorrect.

### Application defect

The documented setup completes, but the application still fails its success check for a reproducible code-related reason.

### Execution unsupported

RepoReady cannot safely or reliably execute the repository using the capabilities of the MVP.

## 9. Finding schema

Each finding should use this data structure:

```ts
type Finding = {
  id: string;
  title: string;
  category:
    | "expected-prerequisite"
    | "documentation-gap"
    | "environment-incompatible"
    | "permission-required"
    | "setup-defect"
    | "application-defect"
    | "unsupported";
  severity: "info" | "warning" | "blocking";
  observedFailure: string;
  rootCause: string;
  evidence: Array<{
    source: "command" | "file" | "process" | "network";
    reference: string;
    detail: string;
  }>;
  immediateAction: string;
  verificationStep: string;
  permanentFix?: string;
};
```

## 10. Repository analysis

The analyser should inspect, when available:

* README.md;
* CONTRIBUTING.md;
* package.json;
* package-lock.json;
* pnpm-lock.yaml;
* yarn.lock;
* .nvmrc;
* .node-version;
* .env.example;
* Dockerfile;
* docker-compose.yml;
* compose.yml;
* Makefile;
* prisma/schema.prisma;
* migration directories;
* GitHub Actions workflows;
* source references to process.env;
* scripts in package.json.

The analyser should extract:

* package manager;
* runtime version;
* install command;
* development command;
* build command;
* test command;
* migration commands;
* expected services;
* environment variables;
* ports;
* health endpoints;
* likely success checks.

## 11. Execution architecture

### 11.1 Web application

Use Next.js with TypeScript and Tailwind CSS.

### 11.2 API

Use Next.js route handlers or server actions for:

* repository submission;
* analysis;
* execution-job creation;
* job-status retrieval;
* report generation.

### 11.3 Repository workspace

Clone repositories into a temporary per-job directory.

Delete temporary repository data after the job completes or expires.

### 11.4 Execution runner

Use Docker when available.

Run commands inside a disposable Linux container with:

* time limit;
* memory limit;
* CPU limit;
* no host filesystem mounts other than the job workspace;
* no host Docker socket inside the repository container;
* output-size limit.

For the hackathon build, execute only a controlled allowlist of commands and package scripts.

### 11.5 Persistence

For the MVP, use SQLite, a lightweight local database, or filesystem-backed job storage.

Persist:

* job metadata;
* repository analysis;
* timeline events;
* findings;
* final report.

Do not add authentication.

### 11.6 AI integration

Use GPT-5.6 to:

* interpret setup documentation;
* correlate command failures with repository evidence;
* classify obstacles;
* generate structured findings;
* generate the README patch;
* produce a concise final explanation.

AI responses must use structured JSON validated with Zod.

The model must not directly execute commands. The application controls execution and provides selected evidence to the model.

## 12. Deterministic sample repository

Create a fixture or separate public repository that intentionally contains:

1. a valid Node.js application;
2. a missing Node.js version in the README;
3. a PostgreSQL service in Docker Compose;
4. a DATABASE_URL entry in .env.example;
5. an undocumented database startup step;
6. an existing migration command omitted from the README;
7. a README that claims port 3000;
8. an application that actually uses port 3001;
9. an optional AI feature requiring OPENAI_API_KEY;
10. a health endpoint that works without OPENAI_API_KEY.

The sample must ultimately run after RepoReady applies its bounded recovery actions.

The sample repository is the canonical demo path and must be tested before submission.

## 13. Results design

The interface should not use one simplistic red or green result.

Use restrained status colours with labels and icons.

The main result should be phrased as a conclusion, for example:

“Core application verified after two onboarding corrections.”

Followed by:

“An OpenAI API key is required only for the optional AI feature.”

The result page should contain these sections:

1. Executive summary.
2. Readiness status.
3. Before-and-after metrics.
4. Setup timeline.
5. Prerequisites.
6. Findings.
7. Suggested patch.
8. Technical evidence.

## 14. Metrics

Display:

* time to verified startup;
* commands attempted;
* failed commands;
* undocumented interventions;
* expected external prerequisites;
* manual decisions;
* verified services;
* verification checks passed.

Do not display a single unexplained reproducibility percentage.

## 15. UI requirements

The UI must be polished enough for a recorded demonstration.

Use:

* clean developer-tool visual language;
* readable monospace command output;
* clear information hierarchy;
* progressive disclosure for logs;
* responsive desktop layout;
* loading and empty states;
* error boundaries;
* copy buttons for commands and patches;
* subtle motion for timeline events.

Avoid:

* excessive gradients;
* fake terminal clutter;
* generic AI sparkle imagery;
* decorative charts without meaning;
* an entire interface made of red and green cards.

## 16. Demo flow

The canonical demo should take less than two minutes:

1. Open RepoReady.
2. Choose the sample repository.
3. Show repository analysis.
4. Start onboarding verification.
5. Watch the timeline reveal:

   * undocumented Node version;
   * missing DATABASE_URL;
   * existing Compose service;
   * missing migration step;
   * incorrect port;
   * optional API-key requirement.
6. Show successful health verification.
7. Show readiness result.
8. Open the suggested README patch.
9. Show before-and-after onboarding metrics.

## 17. Acceptance criteria

The MVP is complete when:

1. The application starts locally from documented commands.
2. The user can submit a public GitHub URL.
3. The sample repository can be selected without typing a URL.
4. RepoReady analyses relevant repository files.
5. The analysis is shown in the UI.
6. The sample setup executes in an isolated or controlled runner.
7. Timeline events appear in execution order.
8. Obstacles use the defined classification model.
9. Findings contain repository or command evidence.
10. The sample reaches a verified health check.
11. The final report distinguishes optional API credentials from setup defects.
12. A valid README patch is generated.
13. Refreshing the result page does not lose the report.
14. Type checking passes.
15. Linting passes.
16. Automated tests cover classification and report generation.
17. A smoke test covers the sample-repository workflow.
18. README contains installation, architecture, supported platforms, demo instructions, and explanation of GPT-5.6 and Codex usage.
19. No secrets are committed.
20. The application is deployed or packaged in a form judges can test without reconstructing the development environment.

## 18. Priority order

When time is limited, implement in this order:

### P0

* polished input page;
* deterministic sample repository;
* static repository analysis;
* execution timeline;
* obstacle classification;
* final report;
* README patch;
* verified sample workflow.

### P1

* arbitrary public repository cloning;
* Docker execution;
* persistent reports;
* real GPT-5.6 diagnosis;
* before-and-after metrics.

### P2

* live streaming logs;
* GitHub pull request creation;
* additional language support;
* advanced security analysis;
* historical comparison.

Never sacrifice the complete sample workflow to implement P2 features.

## 19. Final implementation rule

The end-to-end sample experience is the product.

A smaller system that reliably demonstrates repository analysis, execution, diagnosis, verification, and patch generation is better than a broad system where arbitrary repositories frequently fail without a useful report.
