import { S3Client } from "@aws-sdk/client-s3";
import { Pool } from "pg";
import { createArtifactStore, registerVersion } from "./version-artifacts.js";

const [directory, attemptId, sequence = "1"] = process.argv.slice(2);
const versionNo = Number(sequence);
if (!directory || !attemptId || !Number.isSafeInteger(versionNo) || versionNo < 1) {
  throw new Error("Pass the artifact directory, attempt ID and optional positive version number.");
}

const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = process.env;
if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
  throw new Error("Object storage configuration is incomplete.");
}

const client = new S3Client({
  endpoint: S3_ENDPOINT,
  region: process.env.S3_REGION ?? "us-east-1",
  forcePathStyle: true,
  credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY },
});
const pool = new Pool({
  host: process.env.DATABASE_HOST,
  database: process.env.POSTGRES_DB,
  user: process.env.POSTGRES_USER,
  password: process.env.POSTGRES_PASSWORD,
});

try {
  const registration = await registerVersion(directory, attemptId, versionNo, createArtifactStore(client, S3_BUCKET), pool);
  console.log(JSON.stringify(registration));
} finally {
  await pool.end();
  client.destroy();
}
