import type { PoolClient } from "pg";
import { query, withTransaction } from "./db";
import { flushNotifications, logEvent } from "./notify";

// ---------- Historial de estatus ----------

export type HistoryAction = "created" | "paused" | "resumed" | "preferences" | "plan_changed" | "cancelled" | "completed";
export type HistoryActor = "customer" | "company" | "system";

export type HistoryEntry = {
  id: string;
  mandate_id: string;
  action: HistoryAction;
  status: string;
  actor: HistoryActor;
  detail: string | null;
  created_at: Date;
};

/** Registra un cambio en el historial de la domiciliación (dentro de la transacción si se pasa `db`). */
export async function recordHistory(
  db: Pick<PoolClient, "query"> | null,
  e: { mandateId: string; action: HistoryAction; status: string; actor: HistoryActor; detail?: string | null },
): Promise<void> {
  const sql = `INSERT INTO mandate_history (mandate_id, action, status, actor, detail) VALUES ($1, $2, $3, $4, $5)`;
  const values = [e.mandateId, e.action, e.status, e.actor, e.detail ?? null];
  if (db) await db.query(sql, values);
  else await query(sql, values);
}

/** Historial de varias domiciliaciones, agrupado por id y del más reciente al más antiguo. */
export async function getHistory(mandateIds: string[]): Promise<Map<string, HistoryEntry[]>> {
  const map = new Map<string, HistoryEntry[]>();
  if (!mandateIds.length) return map;
  const { rows } = await query<HistoryEntry>(
    `SELECT id::text, mandate_id, action, status, actor, detail, created_at FROM mandate_history
      WHERE mandate_id = ANY($1::uuid[]) ORDER BY created_at DESC, id DESC`,
    [mandateIds],
  );
  for (const r of rows) map.set(r.mandate_id, [...(map.get(r.mandate_id) ?? []), r]);
  return map;
}

// Cancelación de una domiciliación (mandato), por el cliente o por la empresa.
//
// - El mandato queda en 'cancelled' con quién lo canceló, cuándo y por qué.
// - Los cobros que aún no se envían se cancelan.
// - Una solicitud CoDi que ya está en el banco no se puede retirar: el cliente puede
//   autorizarla o dejarla vencer, pero ya no se reenvía (ver expireCharge en billing.ts).
// - Se avisa al cliente por su canal (WhatsApp/SMS) y queda en la actividad de la empresa.

export type CancelledBy = "customer" | "company";

export const CANCEL_REASONS: Record<CancelledBy, string[]> = {
  customer: [
    "Ya no uso el servicio",
    "Es muy caro",
    "Me cambio de plan o de proveedor",
    "Tuve problemas con el servicio",
    "Prefiero pagar de otra forma",
    "Otro motivo",
  ],
  company: [
    "Falta de pago",
    "El cliente lo solicitó",
    "Baja o fin del servicio",
    "Cambio de plan",
    "Datos del cliente incorrectos",
    "Otro motivo",
  ],
};

/** Valida el motivo elegido y lo combina con el comentario opcional. */
export function buildReason(by: CancelledBy, reason: unknown, comment: unknown): string | null {
  if (typeof reason !== "string" || !CANCEL_REASONS[by].includes(reason)) return null;
  const note = typeof comment === "string" ? comment.trim().replace(/\s+/g, " ").slice(0, 200) : "";
  return note ? `${reason}: ${note}` : reason;
}

/** Cancela el mandato. Devuelve false si no existía o ya estaba cancelado. */
export async function cancelMandate(mandateId: string, by: CancelledBy, reason: string): Promise<boolean> {
  const done = await withTransaction(async (db) => {
    const { rows } = await db.query<{ plan: string; company: string }>(
      `UPDATE mandates m
          SET status = 'cancelled', cancelled_at = now(), cancelled_by = $2, cancel_reason = $3
         FROM plans p JOIN companies co ON co.id = p.company_id
        WHERE m.id = $1 AND p.id = m.plan_id AND m.status <> 'cancelled'
        RETURNING p.name AS plan, co.name AS company`,
      [mandateId, by, reason],
    );
    const m = rows[0];
    if (!m) return false;
    await recordHistory(db, { mandateId, action: "cancelled", status: "cancelled", actor: by, detail: reason });

    await db.query(
      `UPDATE charges SET status = 'cancelled', next_attempt_at = NULL, last_error = 'Domiciliación cancelada'
        WHERE mandate_id = $1 AND status = 'scheduled'`,
      [mandateId],
    );
    const open = await db.query(`SELECT 1 FROM charges WHERE mandate_id = $1 AND status IN ('requesting', 'requested')`, [
      mandateId,
    ]);
    const tail =
      " No recibirás más solicitudes de cobro." +
      (open.rowCount ? " Si tienes una solicitud abierta en tu banco puedes ignorarla; no se volverá a enviar." : "");
    await logEvent(db, {
      mandateId,
      type: "mandate_cancelled",
      message:
        by === "customer"
          ? `Cancelaste tu domiciliación de ${m.plan} con ${m.company}.${tail}`
          : `${m.company} canceló tu domiciliación de ${m.plan}. Motivo: ${reason}.${tail}`,
    });
    return true;
  });
  if (done) await flushNotifications();
  return done;
}
