import { PgBoss } from "pg-boss";
import { requireEnv } from "../env";

// Una sola instancia de pg-boss por proceso, compartida entre el arranque del
// servidor (instrumentation.ts) y las rutas de la API que encolan trabajos.
const g = globalThis as unknown as { __boss?: Promise<PgBoss> };

export function getBoss(): Promise<PgBoss> {
  if (!g.__boss) {
    const starting = (async () => {
      const boss = new PgBoss(requireEnv("DATABASE_URL"));
      boss.on("error", (error: unknown) => console.error("[pg-boss]", error));
      await boss.start(); // crea el esquema `pgboss` la primera vez
      return boss;
    })();

    // Si falla el arranque, permite reintentar en la siguiente llamada.
    starting.catch(() => {
      g.__boss = undefined;
    });
    g.__boss = starting;
  }
  return g.__boss;
}
