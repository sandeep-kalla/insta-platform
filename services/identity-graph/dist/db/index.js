import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "../env.js";
import * as schema from "./schema.js";
export const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: 15,
    idleTimeoutMillis: 30_000,
});
export const db = drizzle(pool, { schema });
export async function checkDbHealth() {
    try {
        await pool.query("SELECT 1");
        return true;
    }
    catch {
        return false;
    }
}
//# sourceMappingURL=index.js.map