import { PgBoss } from "pg-boss";

export const generationQueue = "game-generation";
export const publicationQueue = "game-publication";

export function createGenerationBoss(migrate = false) {
  const boss = new PgBoss({
    host: process.env.DATABASE_HOST,
    database: process.env.POSTGRES_DB,
    user: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD,
    migrate,
    schedule: false,
    supervise: false,
  });
  boss.on("error", () => console.error("Generation queue connection error."));
  return boss;
}
