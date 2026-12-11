import { query } from "./db";
import type { Frequency } from "./format";

// Lecturas para las páginas. Solo servidor.

export type Company = { id: string; name: string };

export type Plan = {
  id: string;
  company_id: string;
  company_name: string;
  name: string;
  concept: string;
  amount: number;
  frequency: Frequency;
  charge_day: number;
  active: boolean;
  mandates_active: number;
  /** Vigencia "YYYY-MM-DD"; null = sin límite. */
  valid_from: string | null;
  valid_until: string | null;
};

export type CompanyAccount = Company & {
  legal_name: string | null;
  rfc: string | null;
  clabe: string | null;
  pey_bank_account_id: string | null;
  pey_codi_status: "PENDING" | "PROCESSING" | "ACTIVE" | "ERROR" | null;
  pey_account_error: string | null;
};

export async function getCompany(id: string): Promise<CompanyAccount | null> {
  const { rows } = await query<CompanyAccount>(
    `SELECT id, name, legal_name, rfc, clabe, pey_bank_account_id, pey_codi_status, pey_account_error
       FROM companies WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

const PLAN_SELECT = `
  SELECT p.id, p.company_id, c.name AS company_name, p.name, p.concept, p.amount, p.frequency,
         p.charge_day, p.active, p.valid_from, p.valid_until,
         (SELECT count(*)::int FROM mandates m WHERE m.plan_id = p.id AND m.status = 'active') AS mandates_active
    FROM plans p JOIN companies c ON c.id = p.company_id`;

export async function getPlan(id: string): Promise<Plan | null> {
  if (!isUuid(id)) return null;
  const { rows } = await query<Plan>(`${PLAN_SELECT} WHERE p.id = $1`, [id]);
  return rows[0] ?? null;
}

export async function getPlans(companyId: string): Promise<Plan[]> {
  const { rows } = await query<Plan>(`${PLAN_SELECT} WHERE p.company_id = $1 ORDER BY p.created_at`, [companyId]);
  return rows;
}

export type Kpis = {
  paid: number;
  failed: number;
  open: number;
  collected: number;
  pending: number;
  firstTry: number;
  rescued: number;
  avgMinutes: number | null;
  activeMandates: number;
};

export async function getKpis(companyId: string): Promise<Kpis> {
  const { rows } = await query<Kpis>(
    `SELECT
       count(*) FILTER (WHERE ch.status = 'paid')::int AS "paid",
       count(*) FILTER (WHERE ch.status = 'failed')::int AS "failed",
       count(*) FILTER (WHERE ch.status IN ('scheduled','requesting','requested'))::int AS "open",
       coalesce(sum(ch.amount) FILTER (WHERE ch.status = 'paid'), 0)::float AS "collected",
       coalesce(sum(ch.amount) FILTER (WHERE ch.status IN ('scheduled','requesting','requested')), 0)::float AS "pending",
       count(*) FILTER (WHERE ch.status = 'paid' AND ch.attempts <= 1)::int AS "firstTry",
       count(*) FILTER (WHERE ch.status = 'paid' AND ch.attempts > 1)::int AS "rescued",
       round(avg(extract(epoch FROM ch.paid_at - ch.requested_at) / 60) FILTER (WHERE ch.status = 'paid'))::float AS "avgMinutes",
       (SELECT count(*)::int FROM mandates m2 JOIN plans p2 ON p2.id = m2.plan_id
         WHERE p2.company_id = $1 AND m2.status = 'active') AS "activeMandates"
     FROM charges ch
     JOIN mandates m ON m.id = ch.mandate_id
     JOIN plans p ON p.id = m.plan_id
    WHERE p.company_id = $1`,
    [companyId],
  );
  return rows[0];
}

export type MandateRow = {
  id: string;
  status: string;
  next_charge_date: string;
  preferred_hour: number;
  reminder_days_before: number;
  accepted_at: Date;
  customer_id: string;
  customer_name: string;
  phone: string;
  plan_id: string;
  plan_name: string;
  concept: string;
  amount: number;
  frequency: Frequency;
  charge_day: number;
  company_name: string;
  last_status: string | null;
  open_charge_id: string | null;
  open_charge_status: string | null;
  cancelled_at: Date | null;
  cancelled_by: "customer" | "company" | null;
  cancel_reason: string | null;
  valid_until: string | null;
};

const MANDATE_SELECT = `
  SELECT m.id, m.status, m.next_charge_date, m.preferred_hour, m.reminder_days_before, m.accepted_at,
         m.cancelled_at, m.cancelled_by, m.cancel_reason, p.valid_until,
         cu.id AS customer_id, cu.name AS customer_name, cu.phone,
         p.id AS plan_id, p.name AS plan_name, p.concept, p.amount, p.frequency, p.charge_day,
         co.name AS company_name,
         (SELECT status FROM charges WHERE mandate_id = m.id ORDER BY due_date DESC, created_at DESC LIMIT 1) AS last_status,
         oc.id AS open_charge_id, oc.status AS open_charge_status
    FROM mandates m
    JOIN customers cu ON cu.id = m.customer_id
    JOIN plans p ON p.id = m.plan_id
    JOIN companies co ON co.id = p.company_id
    LEFT JOIN LATERAL (
      SELECT id, status FROM charges
       WHERE mandate_id = m.id AND status IN ('scheduled','requesting','requested')
       ORDER BY due_date LIMIT 1
    ) oc ON true`;

export async function getCompanyMandates(companyId: string): Promise<MandateRow[]> {
  const { rows } = await query<MandateRow>(
    `${MANDATE_SELECT} WHERE co.id = $1 ORDER BY (m.status = 'cancelled'), m.next_charge_date, cu.name`,
    [companyId],
  );
  return rows;
}

/** Una domiciliación, solo si pertenece a la empresa. */
export async function getCompanyMandate(companyId: string, mandateId: string): Promise<MandateRow | null> {
  if (!isUuid(mandateId)) return null;
  const { rows } = await query<MandateRow>(`${MANDATE_SELECT} WHERE co.id = $1 AND m.id = $2`, [companyId, mandateId]);
  return rows[0] ?? null;
}

export async function getMandateCharges(mandateId: string, limit = 24) {
  const { rows } = await query<{
    id: string;
    due_date: string;
    amount: number;
    status: string;
    attempts: number;
    paid_at: Date | null;
    /** Último aviso de "pago recibido" enviado al cliente para este cobro. */
    receipt_status: string | null;
    receipt_channel: string | null;
    receipt_at: Date | null;
  }>(
    `SELECT ch.id, ch.due_date, ch.amount, ch.status, ch.attempts, ch.paid_at,
            r.notify_status AS receipt_status, r.notify_channel AS receipt_channel, r.created_at AS receipt_at
       FROM charges ch
       LEFT JOIN LATERAL (
         SELECT notify_status, notify_channel, created_at FROM events
          WHERE charge_id = ch.id AND type IN ('paid', 'receipt_resent')
          ORDER BY created_at DESC LIMIT 1
       ) r ON true
      WHERE ch.mandate_id = $1 ORDER BY ch.due_date DESC, ch.created_at DESC LIMIT $2`,
    [mandateId, limit],
  );
  return rows;
}

export type Receipt = {
  id: string;
  amount: number;
  due_date: string;
  paid_at: Date;
  requested_at: Date | null;
  pey_transaction_id: string | null;
  customer_id: string;
  customer_name: string;
  phone: string;
  company_id: string;
  company_name: string;
  legal_name: string | null;
  rfc: string | null;
  plan_name: string;
  concept: string;
};

/** Datos del comprobante de un cobro pagado (null si no existe o no está pagado). */
export async function getReceipt(chargeId: string): Promise<Receipt | null> {
  if (!isUuid(chargeId)) return null;
  const { rows } = await query<Receipt>(
    `SELECT ch.id, ch.amount, ch.due_date, ch.paid_at, ch.requested_at, ch.pey_transaction_id,
            cu.id AS customer_id, cu.name AS customer_name, cu.phone,
            co.id AS company_id, co.name AS company_name, co.legal_name, co.rfc, p.name AS plan_name, p.concept
       FROM charges ch JOIN mandates m ON m.id = ch.mandate_id JOIN customers cu ON cu.id = m.customer_id
       JOIN plans p ON p.id = m.plan_id JOIN companies co ON co.id = p.company_id
      WHERE ch.id = $1 AND ch.status = 'paid'`,
    [chargeId],
  );
  return rows[0] ?? null;
}

export type EventRow = {
  id: string;
  type: string;
  message: string;
  created_at: Date;
  customer_name: string;
  plan_name: string;
};

export async function getCompanyActivity(companyId: string, limit = 12): Promise<EventRow[]> {
  const { rows } = await query<EventRow>(
    `SELECT e.id, e.type, e.message, e.created_at, cu.name AS customer_name, p.name AS plan_name
       FROM events e
       JOIN mandates m ON m.id = e.mandate_id
       JOIN customers cu ON cu.id = m.customer_id
       JOIN plans p ON p.id = m.plan_id
      WHERE p.company_id = $1
      ORDER BY e.created_at DESC, e.id DESC
      LIMIT $2`,
    [companyId, limit],
  );
  return rows;
}

export type Customer = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  notify_channel: "whatsapp" | "sms" | "none";
};

export async function getCustomer(id: string): Promise<Customer | null> {
  if (!isUuid(id)) return null;
  const { rows } = await query<Customer>(`SELECT id, name, phone, email, notify_channel FROM customers WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

export async function findCustomerByPhone(phone: string): Promise<Customer | null> {
  const { rows } = await query<Customer>(`SELECT id, name, phone, email, notify_channel FROM customers WHERE phone = $1`, [phone]);
  return rows[0] ?? null;
}

export async function getCustomerMandates(customerId: string): Promise<MandateRow[]> {
  const { rows } = await query<MandateRow>(
    `${MANDATE_SELECT} WHERE cu.id = $1 ORDER BY (m.status = 'cancelled'), m.next_charge_date`,
    [customerId],
  );
  return rows;
}

export type ChargeRow = {
  id: string;
  mandate_id: string;
  due_date: string;
  amount: number;
  status: string;
  attempts: number;
  next_attempt_at: Date | null;
  requested_at: Date | null;
  expires_at: Date | null;
  paid_at: Date | null;
  pey_transaction_id: string | null;
  plan_name: string;
  company_name: string;
  concept: string;
};

export async function getCustomerCharges(customerId: string, limit = 20): Promise<ChargeRow[]> {
  const { rows } = await query<ChargeRow>(
    `SELECT ch.id, ch.mandate_id, ch.due_date, ch.amount, ch.status, ch.attempts, ch.next_attempt_at,
            ch.requested_at, ch.expires_at, ch.paid_at, ch.pey_transaction_id, p.name AS plan_name, co.name AS company_name, p.concept
       FROM charges ch
       JOIN mandates m ON m.id = ch.mandate_id
       JOIN plans p ON p.id = m.plan_id
       JOIN companies co ON co.id = p.company_id
      WHERE m.customer_id = $1
      ORDER BY (ch.status = 'requested') DESC, ch.due_date DESC, ch.created_at DESC
      LIMIT $2`,
    [customerId, limit],
  );
  return rows;
}

export async function getCustomerEvents(customerId: string, limit = 15) {
  const { rows } = await query<{
    id: string;
    type: string;
    message: string;
    created_at: Date;
    company_name: string;
    notify_status: string | null;
    notify_channel: string | null;
    notify_error: string | null;
  }>(
    `SELECT e.id, e.type, e.message, e.created_at, co.name AS company_name,
            e.notify_status, e.notify_channel, e.notify_error
       FROM events e
       JOIN mandates m ON m.id = e.mandate_id
       JOIN plans p ON p.id = m.plan_id
       JOIN companies co ON co.id = p.company_id
      WHERE m.customer_id = $1
      ORDER BY e.created_at DESC, e.id DESC
      LIMIT $2`,
    [customerId, limit],
  );
  return rows;
}

export function isUuid(s: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}
