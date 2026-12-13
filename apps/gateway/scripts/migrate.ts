import pg from "pg";
import { bindDeploymentProfile, migrate } from "../src/storage/postgres";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
const profile = process.env.DEPLOYMENT_PROFILE;
if (profile === "staging" || profile === "production") {
  if (new URL(process.env.DATABASE_URL).searchParams.getAll("sslmode").join(",") !== "verify-full")
    throw new Error("Set sslmode=verify-full for this deployment profile");
}

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 2_500,
});
try {
  const applied = await migrate(pool);
  if (profile === "demo" || profile === "staging" || profile === "production")
    await bindDeploymentProfile(pool, profile);
  console.log(JSON.stringify({ applied, profile: profile ?? null }));
} catch {
  console.error("Migration failed. Check the PostgreSQL logs in the restricted operator console.");
  process.exitCode = 1;
} finally {
  await pool.end();
}
