import { createServer } from "node:http";
import { Pool } from "pg";
import { serviceIdentitySchema } from "@supernova/shared";
import { startGenerationPipeline } from "./generation-pipeline.js";

const identity = serviceIdentitySchema.parse({
  platform: "Supernova",
  service: "worker",
});

const { DATABASE_HOST, POSTGRES_DB, POSTGRES_USER, POSTGRES_PASSWORD } = process.env;

if (!DATABASE_HOST || !POSTGRES_DB || !POSTGRES_USER || !POSTGRES_PASSWORD) {
  throw new Error("Worker requires DATABASE_HOST, POSTGRES_DB, POSTGRES_USER, and POSTGRES_PASSWORD.");
}

const pool = new Pool({
  host: DATABASE_HOST,
  database: POSTGRES_DB,
  user: POSTGRES_USER,
  password: POSTGRES_PASSWORD,
  connectionTimeoutMillis: 2_000,
  query_timeout: 2_000,
});

pool.on("error", () => console.error("Worker lost an idle database connection."));

const server = createServer(async (request, response) => {
  if (request.method !== "GET" || request.url !== "/health") {
    response.writeHead(404).end();
    return;
  }

  try {
    await pool.query("SELECT 1");
    response.writeHead(200).end("ok");
  } catch {
    response.writeHead(503).end("database unavailable");
  }
});

await startGenerationPipeline(pool);
server.listen(3001, () => console.log(JSON.stringify(identity)));
