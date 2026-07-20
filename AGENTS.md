# RepoReady Agent Instructions

## Product context

RepoReady is an AI developer-onboarding verifier.

Read `docs/PRODUCT_SPEC.md` before planning or implementing product changes. Treat that file as the source of truth for scope, terminology, user flow, architecture, and acceptance criteria.

## Delivery constraint

This is a one-day hackathon project.

Prioritise a polished, deterministic, end-to-end sample workflow over broad repository compatibility. Do not add features outside the product specification unless they are necessary to satisfy an acceptance criterion.

## Technical defaults

* Next.js
* TypeScript with strict mode
* Tailwind CSS
* Zod for runtime validation
* GPT-5.6 for AI analysis
* Docker-based controlled execution where available
* SQLite or filesystem-backed persistence
* Playwright for the critical user journey
* Vitest or the repository's existing test runner for unit tests

Prefer the simplest architecture that can demonstrate the complete product.

## Implementation rules

* Inspect the existing repository before changing architecture.
* Do not invent evidence in reports.
* Keep AI output structured and schema-validated.
* Keep command execution separate from model reasoning.
* Never pass secrets into model prompts or logs.
* Do not execute unrestricted model-generated shell commands.
* Preserve an explicit allowlist for supported setup actions.
* Keep the sample repository workflow deterministic.
* Clearly distinguish expected prerequisites from documentation and setup defects.
* Add meaningful loading, empty, failure, and unsupported states.
* Do not claim success until a configured verification check passes.

## Verification

Before declaring a milestone complete:

1. run type checking;
2. run linting;
3. run relevant unit tests;
4. exercise the affected workflow;
5. run the critical Playwright smoke test when practical.

The final project is complete only when all P0 acceptance criteria in `docs/PRODUCT_SPEC.md` are satisfied and the sample workflow can be demonstrated from start to finish.
