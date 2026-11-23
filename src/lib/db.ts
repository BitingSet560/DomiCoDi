import { Pool, types, type PoolClient, type QueryResultRow } from "pg";
import { requireEnv } from "./env";

// Un solo pool por proceso. Se guarda en globalThis para que el recargado en
// caliente de Next.js en desarrollo no abra conexiones nuevas cada vez.
const globalForDb = globalThis as unknown as { pgPool?: Pool };

export function getPool(): Pool {
  if (!globalForDb.pgPool) {
    globalForDb.pgPool = new Pool({
      connectionString: requireEnv("DATABASE_URL"),
      max: 10,
    });
  }
  return globalForDb.pgPool;
}

// `date` se lee como string "YYYY-MM-DD" (sin corrimientos de zona horaria) y
// `numeric` como number (los montos son <= 1,000,000 con 2 decimales).
types.setTypeParser(1082, (v) => v);
types.setTypeParser(1700, (v) => Number(v));

export function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[],
) {
  return getPool().query<T>(text, params);
}

/** Ejecuta `fn` dentro de una transacción con un cliente dedicado. */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
