import pg from "pg";
import { migrate } from "../src/storage/postgres";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 2_500,
});
try {
  const applied = await migrate(pool);
  console.log(JSON.stringify({ applied }));
} catch {
  console.error("Migration failed. Check the PostgreSQL logs in the restricted operator console.");
  process.exitCode = 1;
} finally {
  await pool.end();
}
