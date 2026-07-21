import pg from "pg";
import { loadLocalEnvironment } from "../src/env.mjs";

loadLocalEnvironment();

if (!process.env.DATABASE_URL) {
  console.error("Migration blocked: DATABASE_URL is required.");
  process.exit(1);
}

const transientMessages = ["Connection terminated unexpectedly", "ECONNRESET", "the database system is starting up"];

for (let attempt = 1; attempt <= 5; attempt += 1) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 3_000 });
  try {
    await client.connect();
    await client.query(`
      create table if not exists onboarding_checks (
        id serial primary key,
        created_at timestamptz not null default now()
      )
    `);
    await client.end();
    console.log("Migration complete: onboarding_checks is ready.");
    break;
  } catch (error) {
    await client.end().catch(() => undefined);
    const message = error instanceof Error ? error.message : String(error);
    const retryable = transientMessages.some((candidate) => message.includes(candidate));
    if (!retryable || attempt === 5) throw error;
    console.warn(`PostgreSQL connection was transiently unavailable; retrying migration (${attempt}/5).`);
    await new Promise((resolve) => setTimeout(resolve, attempt * 250));
  }
}
