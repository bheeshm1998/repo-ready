import http from "node:http";
import pg from "pg";
import { loadLocalEnvironment } from "./env.mjs";

loadLocalEnvironment();

const PORT = 3001;
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  console.error("Startup blocked: DATABASE_URL is required.");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 3_000 });

try {
  await pool.query("select id from onboarding_checks limit 1");
} catch (error) {
  console.error(`Startup blocked: database is not ready or migrations are missing. ${error.message}`);
  await pool.end();
  process.exit(1);
}

const server = http.createServer(async (request, response) => {
  if (request.url === "/health") {
    await pool.query("select 1");
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({
      status: "ok",
      database: "connected",
      aiFeature: process.env.OPENAI_API_KEY ? "available" : "optional-key-missing",
    }));
    return;
  }

  if (request.url === "/ai-summary" && !process.env.OPENAI_API_KEY) {
    response.writeHead(503, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: "OPENAI_API_KEY is required for this optional endpoint." }));
    return;
  }

  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ service: "acme-tasks", port: PORT }));
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Acme Tasks listening at http://127.0.0.1:${PORT}`);
});

async function shutdown() {
  server.close();
  await pool.end();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
