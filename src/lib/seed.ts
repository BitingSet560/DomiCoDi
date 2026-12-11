import { withTransaction } from "./db";
import { firstChargeDate, formatMoney, TERMS_VERSION, todayMx, TZ } from "./format";

// Datos de ejemplo para la demo: planes, clientes con mandatos y un historial de cobros
// para que los KPIs tengan números desde el primer momento. Solo corre si la empresa aún no
// tiene planes. Los clientes de ejemplo se comparten entre empresas (mismo celular).

const CUSTOMERS = [
  { name: "María López", phone: "5512345678", hour: 9, history: ["paid:1:9", "paid:1:10", "paid:1:9"] },
  { name: "Jorge Ramírez", phone: "5523456789", hour: 19, history: ["paid:2:20", "paid:1:19", "paid:1:20"] },
  { name: "Ana Torres", phone: "5534567890", hour: 12, history: ["paid:1:13", "failed:3:0", "paid:2:12"] },
  { name: "Luis Hernández", phone: "5545678901", hour: 8, history: ["paid:1:8", "paid:1:8"] },
  { name: "Sofía Martínez", phone: "5556789012", hour: 21, history: ["paid:3:21", "paid:2:21"] },
];

export async function seedDemo(companyId: string): Promise<void> {
  await withTransaction(async (db) => {
    const existing = await db.query(`SELECT 1 FROM plans WHERE company_id = $1`, [companyId]);
    if (existing.rowCount) return;

    const plans = await db.query<{ id: string; amount: number; frequency: "monthly" | "weekly"; charge_day: number }>(
      `INSERT INTO plans (company_id, name, concept, amount, frequency, charge_day) VALUES
         ($1, 'Membresía mensual', 'Membresia Gimnasio Pulso', 599, 'monthly', 5),
         ($1, 'Clases de natación', 'Natacion Gimnasio Pulso', 280, 'weekly', 1)
       RETURNING id, amount, frequency, charge_day`,
      [companyId],
    );

    for (const [i, c] of CUSTOMERS.entries()) {
      const plan = plans.rows[i % 2 === 0 ? 0 : 1];
      const cust = await db.query<{ id: string }>(
        // Teléfonos ficticios: sin avisos reales para no mandar mensajes a desconocidos.
        `INSERT INTO customers (name, phone, notify_channel) VALUES ($1, $2, 'none')
         ON CONFLICT (phone) DO UPDATE SET name = customers.name RETURNING id`,
        [c.name, c.phone],
      );
      const step = plan.frequency === "monthly" ? "1 month" : "7 days";
      const mandate = await db.query<{ id: string }>(
        `INSERT INTO mandates (plan_id, customer_id, next_charge_date, preferred_hour, terms_version, accepted_at)
         VALUES ($1, $2, $3, $4, $5, now() - ($6::int * interval '${step}') - interval '3 days')
         RETURNING id`,
        [plan.id, cust.rows[0].id, firstChargeDate(plan.frequency, plan.charge_day), c.hour, TERMS_VERSION, c.history.length],
      );

      await db.query(
        `INSERT INTO mandate_history (mandate_id, action, status, actor, detail, created_at)
         SELECT id, 'created', 'active', 'customer', 'Alta con mandato digital firmado', accepted_at
           FROM mandates WHERE id = $1`,
        [mandate.rows[0].id],
      );

      // Historial: el cobro k-ésimo fue hace (n - k) periodos.
      for (const [k, h] of c.history.entries()) {
        const [status, attempts, paidHour] = h.split(":");
        const ago = c.history.length - k;
        const charge = await db.query<{ id: string; due_date: string }>(
          `INSERT INTO charges (mandate_id, due_date, amount, status, attempts, requested_at, expires_at, paid_at, last_error)
           SELECT $1, d, $2, $3, $4::int,
                  (d + make_interval(hours => $5::int)) AT TIME ZONE '${TZ}' + ($4::int - 1) * interval '1 hour',
                  (d + make_interval(hours => $5::int)) AT TIME ZONE '${TZ}' + ($4::int - 1) * interval '1 hour' + interval '10 minutes',
                  CASE WHEN $3 = 'paid'
                       THEN (d + make_interval(hours => $6::int, mins => 7)) AT TIME ZONE '${TZ}' + ($4::int - 1) * interval '1 hour'
                  END,
                  CASE WHEN $3 = 'failed' THEN 'La solicitud venció sin autorización' END
             FROM (SELECT ($7::date - $8::int * interval '${step}')::date AS d) x
           RETURNING id, due_date`,
          [mandate.rows[0].id, plan.amount, status, attempts, c.hour, Number(paidHour) || c.hour, todayMx(), ago],
        );
        await db.query(
          `INSERT INTO events (mandate_id, charge_id, type, message, created_at)
           SELECT $1, $2, $3, $4, coalesce(paid_at, expires_at) FROM charges WHERE id = $2`,
          [
            mandate.rows[0].id,
            charge.rows[0].id,
            status === "paid" ? "paid" : "charge_failed",
            status === "paid"
              ? `Pago de ${formatMoney(plan.amount)} confirmado vía SPEI${Number(attempts) > 1 ? ` en el intento ${attempts}` : ""}.`
              : `La solicitud no se autorizó después de ${attempts} intentos.`,
          ],
        );
      }
    }
  });
}
