import { query } from "./db";
import { todayMx } from "./format";

// Reportes de cobranza por mes para el panel de la empresa.
//
// "Esperado" del mes = cobros ya creados (pagados, vencidos o en curso) + cobros futuros que
// aún no se generan pero que vienen de suscripciones activas (proyección con la frecuencia
// del plan desde next_charge_date). Los cobros cancelados no cuentan.

export type ReportMonth = { month: string; start: string; end: string; label: string; prev: string; next: string };

function shift(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/** Valida "YYYY-MM"; si no es válido usa el mes actual (CDMX). */
export function parseMonth(raw: string | null | undefined): ReportMonth {
  const month = raw && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) ? raw : todayMx().slice(0, 7);
  const text = new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}-01T00:00:00Z`),
  );
  const label = text.charAt(0).toUpperCase() + text.slice(1);
  return { month, start: `${month}-01`, end: `${shift(month, 1)}-01`, label, prev: shift(month, -1), next: shift(month, 1) };
}

export type StatusBucket = "paid" | "failed" | "pending";

const BUCKET_SQL = `CASE WHEN ch.status = 'paid' THEN 'paid' WHEN ch.status = 'failed' THEN 'failed' ELSE 'pending' END`;

/** Cobros del mes (reales + proyectados), una fila por cobro. Base de los totales y del CSV. */
const MONTH_CHARGES_SQL = `
  SELECT ch.id::text AS id, ch.due_date::text AS due_date, ch.amount::float AS amount, ${BUCKET_SQL} AS bucket,
         ch.status, ch.attempts, ch.paid_at, ch.codi_id, false AS projected,
         p.id::text AS plan_id, p.name AS plan_name, cu.name AS customer_name, cu.phone
    FROM charges ch
    JOIN mandates m ON m.id = ch.mandate_id
    JOIN plans p ON p.id = m.plan_id
    JOIN customers cu ON cu.id = m.customer_id
   WHERE p.company_id = $1 AND ch.due_date >= $2::date AND ch.due_date < $3::date AND ch.status <> 'cancelled'
  UNION ALL
  SELECT NULL, d::date::text, p.amount::float, 'pending', 'projected', 0, NULL, NULL, true,
         p.id::text, p.name, cu.name, cu.phone
    FROM mandates m
    JOIN plans p ON p.id = m.plan_id
    JOIN customers cu ON cu.id = m.customer_id
    CROSS JOIN LATERAL generate_series(
      m.next_charge_date::timestamp, least($3::date - 1, coalesce(p.valid_until, $3::date - 1))::timestamp,
      CASE p.frequency WHEN 'weekly' THEN interval '7 days' WHEN 'biweekly' THEN interval '14 days'
                       ELSE interval '1 month' END) AS d
   WHERE p.company_id = $1 AND m.status = 'active' AND d >= $2::date`;

export type MonthCharge = {
  id: string | null;
  due_date: string;
  amount: number;
  bucket: StatusBucket;
  status: string;
  attempts: number;
  paid_at: Date | null;
  codi_id: string | null;
  projected: boolean;
  plan_id: string;
  plan_name: string;
  customer_name: string;
  phone: string;
};

export async function getMonthCharges(companyId: string, m: ReportMonth): Promise<MonthCharge[]> {
  const { rows } = await query<MonthCharge>(`${MONTH_CHARGES_SQL} ORDER BY 2, 12`, [companyId, m.start, m.end]);
  return rows;
}

export type Totals = Record<StatusBucket, { count: number; amount: number }>;

export type CompanyReport = {
  subscriptions: { active: number; paused: number; cancelled: number; completed: number };
  totals: Totals;
  expected: number;
  /** Pagados / (pagados + no cobrados). null si aún no hay cobros cerrados. */
  successRate: number | null;
  /** Monto cobrado / monto esperado del mes. */
  collectedShare: number | null;
  /** Un punto por día del mes. */
  daily: { date: string; expected: number; collected: number; failed: number; pending: number }[];
  /** Pagos cobrados en el mes, por plan. */
  byPlan: { planId: string; name: string; amount: number; count: number }[];
};

export async function getCompanyReport(companyId: string, m: ReportMonth): Promise<CompanyReport> {
  const [charges, subs] = await Promise.all([
    getMonthCharges(companyId, m),
    query<{ status: "active" | "paused" | "cancelled" | "completed"; n: number }>(
      `SELECT m.status, count(*)::int AS n FROM mandates m JOIN plans p ON p.id = m.plan_id
        WHERE p.company_id = $1 GROUP BY m.status`,
      [companyId],
    ),
  ]);

  const totals: Totals = { paid: { count: 0, amount: 0 }, failed: { count: 0, amount: 0 }, pending: { count: 0, amount: 0 } };
  const days = new Map<string, CompanyReport["daily"][number]>();
  for (let d = new Date(`${m.start}T00:00:00Z`); d.toISOString().slice(0, 10) < m.end; d.setUTCDate(d.getUTCDate() + 1)) {
    const date = d.toISOString().slice(0, 10);
    days.set(date, { date, expected: 0, collected: 0, failed: 0, pending: 0 });
  }
  const plans = new Map<string, CompanyReport["byPlan"][number]>();

  for (const c of charges) {
    totals[c.bucket].count += 1;
    totals[c.bucket].amount += c.amount;
    const day = days.get(c.due_date);
    if (day) {
      day.expected += c.amount;
      if (c.bucket === "paid") day.collected += c.amount;
      else if (c.bucket === "failed") day.failed += c.amount;
      else day.pending += c.amount;
    }
    if (c.bucket === "paid") {
      const p = plans.get(c.plan_id) ?? { planId: c.plan_id, name: c.plan_name, amount: 0, count: 0 };
      p.amount += c.amount;
      p.count += 1;
      plans.set(c.plan_id, p);
    }
  }

  const expected = totals.paid.amount + totals.failed.amount + totals.pending.amount;
  const closed = totals.paid.count + totals.failed.count;
  const sub = Object.fromEntries(subs.rows.map((r) => [r.status, r.n]));
  return {
    subscriptions: { active: sub.active ?? 0, paused: sub.paused ?? 0, cancelled: sub.cancelled ?? 0, completed: sub.completed ?? 0 },
    totals,
    expected,
    successRate: closed ? totals.paid.count / closed : null,
    collectedShare: expected ? totals.paid.amount / expected : null,
    daily: [...days.values()],
    byPlan: [...plans.values()].sort((a, b) => b.amount - a.amount),
  };
}

export type SubscriptionRow = {
  customer_name: string;
  phone: string;
  plan_name: string;
  amount: number;
  frequency: string;
  status: string;
  next_charge_date: string;
  accepted_at: Date;
  paid_count: number;
  paid_amount: number;
  failed_count: number;
  pending_count: number;
  cancelled_at: Date | null;
  cancelled_by: "customer" | "company" | null;
  cancel_reason: string | null;
};

/** Todas las suscripciones (mandatos) de la empresa con su historial de cobros. */
export async function getSubscriptions(companyId: string): Promise<SubscriptionRow[]> {
  const { rows } = await query<SubscriptionRow>(
    `SELECT cu.name AS customer_name, cu.phone, p.name AS plan_name, p.amount::float AS amount, p.frequency,
            m.status, m.next_charge_date::text AS next_charge_date, m.accepted_at,
            m.cancelled_at, m.cancelled_by, m.cancel_reason,
            count(*) FILTER (WHERE ch.status = 'paid')::int AS paid_count,
            coalesce(sum(ch.amount) FILTER (WHERE ch.status = 'paid'), 0)::float AS paid_amount,
            count(*) FILTER (WHERE ch.status = 'failed')::int AS failed_count,
            count(*) FILTER (WHERE ch.status IN ('scheduled', 'requesting', 'requested'))::int AS pending_count
       FROM mandates m
       JOIN plans p ON p.id = m.plan_id
       JOIN customers cu ON cu.id = m.customer_id
       LEFT JOIN charges ch ON ch.mandate_id = m.id
      WHERE p.company_id = $1
      GROUP BY m.id, cu.name, cu.phone, p.name, p.amount, p.frequency
      ORDER BY CASE m.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 WHEN 'completed' THEN 2 ELSE 3 END, cu.name`,
    [companyId],
  );
  return rows;
}
