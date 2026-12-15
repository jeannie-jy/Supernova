import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { createGenerationBoss, generationQueue, publicationQueue } from "../src/generation/queue.ts";
import { gameplayAnalysisQueue } from "@supernova/shared";

const pool = new Pool({
  host: process.env.DATABASE_HOST,
  database: process.env.POSTGRES_DB,
  user: process.env.POSTGRES_USER,
  password: process.env.POSTGRES_PASSWORD,
});

try {
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  const boss = createGenerationBoss(true);
  try {
    await boss.start();
    await boss.createQueue(generationQueue);
    await boss.createQueue(publicationQueue);
    await boss.createQueue(gameplayAnalysisQueue);
  } finally {
    await boss.stop();
  }
  console.log("Database migrations applied.");
} finally {
  await pool.end();
}
