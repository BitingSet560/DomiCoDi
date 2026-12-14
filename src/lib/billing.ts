import { getPool, query, withTransaction } from "./db";
import { PeyError } from "./pey";
import { syncPayoutAccounts } from "./payout";
import { flushNotifications, logEvent } from "./notify";
import { recordHistory } from "./mandates";
import { canSimulateAuthorization, checkPaid, isMockTransaction, REQUEST_EXPIRATION_SECONDS, sendCodiRequest } from "./codi";
import type { PoolClient } from "pg";
import { formatDate, formatDateTime, formatHour, formatMoney, receiptFolio, TZ, todayMx } from "./format";

// Motor de cobranza. Lo ejecuta cada minuto el job `billing-tick` (pg-boss) y
// también, de forma puntual, las acciones "Cobrar ahora" / "Pagar ahora".
//
// Ciclo de vida de un cobro:
//   scheduled ──(llega su hora óptima)──> requesting ──(Pey OK)──> requested
//   requested ──(el cliente autoriza)──> paid
//   requested ──(expira)──> scheduled (reintento) ... hasta MAX_ATTEMPTS ──> failed

export const MAX_ATTEMPTS = Number(process.env.CODI_MAX_ATTEMPTS ?? 3);
const RETRY_DELAY_MINUTES = Number(process.env.CODI_RETRY_DELAY_MINUTES ?? 60);

const ADVANCE_SQL = `
  CASE p.frequency
    WHEN 'weekly'   THEN m.next_charge_date + 7
    WHEN 'biweekly' THEN m.next_charge_date + 14
    ELSE (m.next_charge_date + interval '1 month')::date
  END`;

/** Hora óptima del día del cobro (hora de CDMX) convertida a timestamptz. */
const OPTIMAL_TIME_SQL = `
  ((m.next_charge_date + make_interval(hours => m.preferred_hour)) AT TIME ZONE '${TZ}')`;

/** 1) Crea el cobro de cada mandato activo cuya fecha ya llegó y avanza su próxima fecha. */
async function generateDueCharges(): Promise<number> {
  return withTransaction(async (db) => {
    const { rows } = await db.query<{ id: string; charge_id: string | null; due: string; amount: number; company: string }>(
      `WITH due AS (
         SELECT m.id
           FROM mandates m
           JOIN plans p ON p.id = m.plan_id
          WHERE m.status = 'active' AND m.next_charge_date <= $1::date
            -- Fuera de la vigencia del plan ya no se generan cobros.
            AND (p.valid_until IS NULL OR m.next_charge_date <= p.valid_until)
          FOR UPDATE OF m SKIP LOCKED
       ),
       ins AS (
         INSERT INTO charges (mandate_id, due_date, amount, next_attempt_at)
         SELECT m.id, m.next_charge_date, p.amount, greatest(now(), ${OPTIMAL_TIME_SQL})
           FROM mandates m JOIN plans p ON p.id = m.plan_id
          WHERE m.id IN (SELECT id FROM due)
         ON CONFLICT (mandate_id, due_date) DO NOTHING
         RETURNING id, mandate_id, due_date, amount
       ),
       adv AS (
         UPDATE mandates m SET next_charge_date = ${ADVANCE_SQL}
           FROM plans p
          WHERE p.id = m.plan_id AND m.id IN (SELECT id FROM due)
       )
       SELECT ins.mandate_id AS id, ins.id AS charge_id, ins.due_date AS due, ins.amount, c.name AS company
         FROM ins
         JOIN mandates m ON m.id = ins.mandate_id
         JOIN plans p ON p.id = m.plan_id
         JOIN companies c ON c.id = p.company_id`,
      [todayMx()],
    );
    for (const r of rows) {
      await logEvent(db, {
        mandateId: r.id,
        chargeId: r.charge_id,
        type: "charge_created",
        message: `Se programó el cobro de ${formatMoney(r.amount)} de ${r.company} para el ${formatDate(r.due)}.`,
      });
    }
    return rows.length;
  });
}

/** 2) Recordatorio N días antes del cobro (una sola vez por fecha). */
async function sendReminders(): Promise<number> {
  const { rows } = await query<{
    id: string;
    next_charge_date: string;
    preferred_hour: number;
    amount: number;
    company: string;
  }>(
    `SELECT m.id, m.next_charge_date, m.preferred_hour, p.amount, c.name AS company
       FROM mandates m
       JOIN plans p ON p.id = m.plan_id
       JOIN companies c ON c.id = p.company_id
      WHERE m.status = 'active'
        AND (p.valid_until IS NULL OR m.next_charge_date <= p.valid_until)
        AND m.reminder_days_before > 0
        AND m.next_charge_date - m.reminder_days_before <= $1::date
        AND m.next_charge_date > $1::date
        AND NOT EXISTS (SELECT 1 FROM events e
                         WHERE e.mandate_id = m.id AND e.type = 'reminder' AND e.ref_date = m.next_charge_date)`,
    [todayMx()],
  );
  for (const r of rows) {
    // En producción aquí se enviaría SMS / WhatsApp / push. En el MVP queda en el buzón del cliente.
    await logEvent(getPool(), {
      mandateId: r.id,
      type: "reminder",
      refDate: r.next_charge_date,
      message:
        `Recordatorio: el ${formatDate(r.next_charge_date)} cerca de las ${formatHour(r.preferred_hour)} ` +
        `te llegará la solicitud CoDi de ${r.company} por ${formatMoney(r.amount)}. ` +
        `Solo tienes que autorizarla en tu app bancaria.`,
    });
  }
  return rows.length;
}

/** 3) Revisa los cobros enviados: los pagados se confirman y los vencidos se reintentan. */
async function syncRequestedCharges(): Promise<void> {
  // Cobros que se quedaron "enviando" (p. ej. el proceso se reinició): se vuelven a programar.
  await query(
    `UPDATE charges SET status = 'scheduled', next_attempt_at = now()
      WHERE status = 'requesting' AND next_attempt_at < now() - interval '10 minutes'`,
  );

  const { rows } = await query<{ id: string; pey_transaction_id: string; expired: boolean }>(
    `SELECT id, pey_transaction_id, expires_at < now() AS expired FROM charges WHERE status = 'requested'`,
  );
  for (const c of rows) {
    try {
      const paidAt = await checkPaid(c.pey_transaction_id);
      if (paidAt) {
        await markChargePaid(c.id, paidAt);
        continue;
      }
    } catch (error) {
      console.error("[billing] no se pudo consultar la transacción", c.pey_transaction_id, error);
    }
    if (c.expired) await expireCharge(c.id);
  }
}

async function expireCharge(chargeId: string): Promise<void> {
  await withTransaction(async (db) => {
    const { rows } = await db.query<{ mandate_id: string; attempts: number; next_attempt_at: Date; status: string }>(
      `UPDATE charges
          SET status = CASE WHEN m.status = 'cancelled' THEN 'cancelled'
                            WHEN attempts >= $2 THEN 'failed' ELSE 'scheduled' END,
              next_attempt_at = CASE WHEN attempts >= $2 OR m.status = 'cancelled' THEN NULL
                                     ELSE now() + make_interval(mins => $3) END,
              last_error = 'La solicitud venció sin autorización'
         FROM mandates m
        WHERE charges.id = $1 AND charges.status = 'requested' AND m.id = charges.mandate_id
        RETURNING charges.mandate_id, charges.attempts, charges.next_attempt_at, charges.status`,
      [chargeId, MAX_ATTEMPTS, RETRY_DELAY_MINUTES],
    );
    const c = rows[0];
    // Domiciliación cancelada: la solicitud vence y ya no se reenvía ni se avisa.
    if (!c || c.status === "cancelled") return;
    await logEvent(db, {
      mandateId: c.mandate_id,
      chargeId,
      type: c.status === "failed" ? "charge_failed" : "charge_expired",
      message:
        c.status === "failed"
          ? `La solicitud no se autorizó después de ${c.attempts} intentos. Puedes pagarla desde tu panel cuando quieras.`
          : `La solicitud venció sin autorización. Te la reenviaremos el ${formatDateTime(c.next_attempt_at)} ` +
            `(intento ${c.attempts + 1} de ${MAX_ATTEMPTS}).`,
    });
  });
}

/** 4) Toma los cobros cuya hora llegó y envía la solicitud CoDi. */
async function dispatchDueCharges(onlyChargeId?: string): Promise<number> {
  const { rows } = await query<{ id: string }>(
    `UPDATE charges SET status = 'requesting', next_attempt_at = now()
      WHERE id IN (SELECT ch.id FROM charges ch JOIN mandates m ON m.id = ch.mandate_id
                    WHERE ch.status = 'scheduled' AND ch.next_attempt_at <= now()
                      AND m.status = 'active' AND ($1::uuid IS NULL OR ch.id = $1::uuid)
                    FOR UPDATE OF ch SKIP LOCKED)
      RETURNING id`,
    [onlyChargeId ?? null],
  );
  for (const r of rows) await requestCharge(r.id);
  return rows.length;
}

async function requestCharge(chargeId: string): Promise<void> {
  const { rows } = await query<{
    mandate_id: string;
    amount: number;
    attempts: number;
    phone: string;
    concept: string;
    company: string;
    pey_bank_account_id: string | null;
  }>(
    `SELECT ch.mandate_id, ch.amount, ch.attempts, cu.phone, p.concept, co.name AS company,
            CASE WHEN co.pey_codi_status = 'ACTIVE' THEN co.pey_bank_account_id END AS pey_bank_account_id
       FROM charges ch
       JOIN mandates m ON m.id = ch.mandate_id
       JOIN plans p ON p.id = m.plan_id
       JOIN companies co ON co.id = p.company_id
       JOIN customers cu ON cu.id = m.customer_id
      WHERE ch.id = $1 AND ch.status = 'requesting'`,
    [chargeId],
  );
  const c = rows[0];
  if (!c) return;

  try {
    const result = await sendCodiRequest({
      amount: c.amount,
      phoneNumber: c.phone,
      concept: c.concept.slice(0, 40),
      expirationSeconds: REQUEST_EXPIRATION_SECONDS,
      // Cada empresa cobra a su CLABE registrada en Pey (ya activa); si no, a la ligada a la API key.
      bankAccountId: c.pey_bank_account_id ?? undefined,
      metadata: { chargeId, mandateId: c.mandate_id },
    });
    await withTransaction(async (db) => {
      await db.query(
        `UPDATE charges
            SET status = 'requested', attempts = attempts + 1, requested_at = now(),
                expires_at = now() + make_interval(secs => $2), pey_transaction_id = $3, codi_id = $4,
                last_error = NULL
          WHERE id = $1`,
        [chargeId, REQUEST_EXPIRATION_SECONDS, result.transactionId, result.codiId],
      );
      await logEvent(db, {
        mandateId: c.mandate_id,
        chargeId,
        type: "push_sent",
        message: `Te enviamos la solicitud CoDi de ${c.company} por ${formatMoney(c.amount)}. Autorízala en tu app bancaria.`,
      });
    });
  } catch (error) {
    const retryable = !(error instanceof PeyError) || error.retryable;
    const message = error instanceof Error ? error.message : String(error);
    console.error("[billing] error al enviar la solicitud CoDi", chargeId, error);
    await query(
      `UPDATE charges
          SET status = CASE WHEN $2 THEN 'scheduled' ELSE 'failed' END,
              next_attempt_at = CASE WHEN $2 THEN now() + interval '5 minutes' ELSE NULL END,
              last_error = $3
        WHERE id = $1`,
      [chargeId, retryable, message],
    );
    await logEvent(getPool(), {
      mandateId: c.mandate_id,
      chargeId,
      type: "push_error",
      message: retryable
        ? "No pudimos enviar la solicitud CoDi; reintentaremos en 5 minutos."
        : `La solicitud CoDi fue rechazada: ${message}`,
    });
  }
}

/** Confirma un pago y ajusta la hora óptima del mandato con base en cuándo suele pagar el cliente. */
export async function markChargePaid(chargeId: string, paidAt = new Date()): Promise<boolean> {
  return withTransaction(async (db) => {
    const { rows } = await db.query<{ mandate_id: string; amount: number; requested_at: Date }>(
      `UPDATE charges SET status = 'paid', paid_at = $2, next_attempt_at = NULL, last_error = NULL
        WHERE id = $1 AND status = 'requested'
        RETURNING mandate_id, amount, requested_at`,
      [chargeId, paidAt],
    );
    const c = rows[0];
    if (!c) return false;
    // Confirmación de la empresa al cliente: solo llega aquí cuando el banco ya liquidó el pago.
    await logEvent(db, { mandateId: c.mandate_id, chargeId, type: "paid", message: await receiptMessage(db, chargeId) });

    // "Momento óptimo": promedio de la hora en que pagó sus últimos 3 cobros.
    const { rows: learned } = await db.query<{ old_hour: number; new_hour: number | null }>(
      `WITH h AS (
         SELECT extract(hour FROM paid_at AT TIME ZONE '${TZ}') AS hr
           FROM charges WHERE mandate_id = $1 AND status = 'paid'
          ORDER BY paid_at DESC LIMIT 3
       ),
       old AS (SELECT preferred_hour FROM mandates WHERE id = $1)
       UPDATE mandates SET preferred_hour = least(22, greatest(6, (SELECT round(avg(hr)) FROM h)::int))
        WHERE id = $1 AND (SELECT count(*) FROM h) >= 2
        RETURNING (SELECT preferred_hour FROM old) AS old_hour, preferred_hour AS new_hour`,
      [c.mandate_id],
    );
    const l = learned[0];
    if (l && l.new_hour !== null && l.new_hour !== l.old_hour) {
      await logEvent(db, {
        mandateId: c.mandate_id,
        type: "optimal_time",
        message: `Notamos que sueles pagar cerca de las ${formatHour(l.new_hour)}. Tus próximas solicitudes llegarán a esa hora.`,
      });
    }
    return true;
  });
}

/** Texto del aviso "pago recibido" que la empresa le manda al cliente (sin emojis: en SMS cuestan el doble). */
export async function receiptMessage(db: Pick<PoolClient, "query">, chargeId: string): Promise<string> {
  const { rows } = await db.query<{
    amount: number;
    due_date: string;
    paid_at: Date;
    plan: string;
    company: string;
    next_charge_date: string | null;
  }>(
    `SELECT ch.amount, ch.due_date, ch.paid_at, p.name AS plan, co.name AS company,
            CASE WHEN m.status = 'active' AND (p.valid_until IS NULL OR m.next_charge_date <= p.valid_until)
                 THEN m.next_charge_date END AS next_charge_date
       FROM charges ch JOIN mandates m ON m.id = ch.mandate_id
       JOIN plans p ON p.id = m.plan_id JOIN companies co ON co.id = p.company_id
      WHERE ch.id = $1`,
    [chargeId],
  );
  const r = rows[0];
  return (
    `Pago recibido: ${r.company} confirma que recibió tu pago de ${formatMoney(r.amount)} por ${r.plan} ` +
    `(cobro del ${formatDate(r.due_date)}), pagado el ${formatDateTime(r.paid_at)} (folio ${receiptFolio(chargeId)}).` +
    (r.next_charge_date ? ` Tu próximo cobro: ${formatDate(r.next_charge_date)}.` : "") +
    ` Gracias por tu pago.`
  );
}

/** Adelanta el próximo cobro del mandato y envía la solicitud CoDi de inmediato. */
export async function chargeNow(mandateId: string): Promise<void> {
  // Si ya hay un cobro pendiente, se reenvía ese en lugar de crear otro.
  const { rows: pending } = await query<{ id: string }>(
    `UPDATE charges SET next_attempt_at = now()
      WHERE id = (SELECT id FROM charges WHERE mandate_id = $1 AND status = 'scheduled'
                   ORDER BY due_date LIMIT 1)
      RETURNING id`,
    [mandateId],
  );
  let chargeId: string | undefined = pending[0]?.id;

  if (!chargeId) {
    const hasOpen = await query(
      `SELECT 1 FROM charges WHERE mandate_id = $1 AND status IN ('requesting','requested')`,
      [mandateId],
    );
    if (hasOpen.rowCount) return; // ya hay una solicitud en curso

    chargeId = await withTransaction(async (db) => {
      const { rows } = await db.query<{ id: string; due_date: string; amount: number }>(
        `WITH mm AS (SELECT * FROM mandates WHERE id = $1 AND status = 'active' FOR UPDATE),
         ins AS (
           INSERT INTO charges (mandate_id, due_date, amount, next_attempt_at)
           SELECT mm.id, mm.next_charge_date, p.amount, now() FROM mm JOIN plans p ON p.id = mm.plan_id
            WHERE p.valid_until IS NULL OR mm.next_charge_date <= p.valid_until
           ON CONFLICT (mandate_id, due_date) DO NOTHING
           RETURNING id, due_date, amount
         ),
         adv AS (
           UPDATE mandates m SET next_charge_date = ${ADVANCE_SQL}
             FROM plans p WHERE p.id = m.plan_id AND m.id = $1 AND EXISTS (SELECT 1 FROM ins)
         )
         SELECT * FROM ins`,
        [mandateId],
      );
      const c = rows[0];
      if (!c) return undefined;
      await logEvent(db, {
        mandateId,
        chargeId: c.id,
        type: "charge_created",
        message: `Se adelantó el cobro del ${formatDate(c.due_date)} por ${formatMoney(c.amount)}.`,
      });
      return c.id;
    });
  }
  if (chargeId) await dispatchDueCharges(chargeId);
  await flushNotifications();
}

/** Simulación de la app bancaria: el cliente autoriza la solicitud CoDi pendiente. */
export async function simulateAuthorization(chargeId: string): Promise<boolean> {
  // Un cobro real de Pey solo se marca pagado cuando Pey lo confirma, nunca con este botón.
  if (!canSimulateAuthorization()) return false;
  const { rows } = await query<{ pey_transaction_id: string | null }>(
    `SELECT pey_transaction_id FROM charges WHERE id = $1`,
    [chargeId],
  );
  if (!rows[0] || !isMockTransaction(rows[0].pey_transaction_id)) return false;
  const paid = await markChargePaid(chargeId, new Date());
  await flushNotifications();
  return paid;
}

/**
 * 1b) Finaliza las domiciliaciones cuyo plan terminó su vigencia: ya no queda ninguna fecha de
 * cobro dentro del rango y no hay cobros abiertos (los reintentos del último cobro terminan antes).
 */
async function completeEndedMandates(): Promise<number> {
  return withTransaction(async (db) => {
    const { rows } = await db.query<{ id: string; plan: string; company: string; valid_until: string }>(
      `UPDATE mandates m SET status = 'completed'
         FROM plans p JOIN companies co ON co.id = p.company_id
        WHERE p.id = m.plan_id AND m.status IN ('active', 'paused') AND p.valid_until IS NOT NULL
          AND (m.next_charge_date > p.valid_until OR p.valid_until < $1::date)
          AND NOT EXISTS (SELECT 1 FROM charges c
                           WHERE c.mandate_id = m.id AND c.status IN ('scheduled', 'requesting', 'requested'))
        RETURNING m.id, p.name AS plan, co.name AS company, p.valid_until`,
      [todayMx()],
    );
    for (const r of rows) {
      await recordHistory(db, {
        mandateId: r.id,
        action: "completed",
        status: "completed",
        actor: "system",
        detail: `Terminó la vigencia del plan (${formatDate(r.valid_until)})`,
      });
      await logEvent(db, {
        mandateId: r.id,
        type: "mandate_completed",
        message:
          `Tu domiciliación de ${r.plan} con ${r.company} terminó: el plan tenía vigencia hasta el ` +
          `${formatDate(r.valid_until)}. No recibirás más solicitudes de cobro.`,
      });
    }
    return rows.length;
  });
}

export async function runBillingTick(): Promise<void> {
  const created = await generateDueCharges();
  const completed = await completeEndedMandates();
  const reminders = await sendReminders();
  await syncRequestedCharges();
  await syncPayoutAccounts();
  const sent = await dispatchDueCharges();
  const notified = await flushNotifications();
  if (created || completed || reminders || sent || notified) {
    console.log(
      `[billing] cobros creados: ${created}, finalizadas: ${completed}, recordatorios: ${reminders}, ` +
        `solicitudes enviadas: ${sent}, avisos: ${notified}`,
    );
  }
}
