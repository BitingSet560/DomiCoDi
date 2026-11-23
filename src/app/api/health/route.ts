import { connection, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getBoss } from "@/lib/jobs/boss";
import { QUEUES } from "@/lib/jobs/queues";

// Ruta de verificación para desarrollo. Bórrala o protégela antes de publicar.
//   /api/health        -> comprueba la conexión a Postgres
//   /api/health?ping=1 -> además encola un trabajo de prueba en pg-boss
export async function GET(request: Request) {
  await connection();
  try {
    const { rows } = await query<{ now: Date }>("SELECT now() AS now");
    const result: Record<string, unknown> = { ok: true, dbTime: rows[0].now };

    if (new URL(request.url).searchParams.get("ping") === "1") {
      const boss = await getBoss();
      result.pingJobId = await boss.send(QUEUES.ping, { at: new Date().toISOString() });
    }

    return NextResponse.json(result);
  } catch (error) {
    console.error("[health]", error);
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Error desconocido" },
      { status: 500 },
    );
  }
}
