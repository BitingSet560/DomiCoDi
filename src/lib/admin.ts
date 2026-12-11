import { query } from "./db";
import { todayMx } from "./format";

// Consultas del panel de superusuario (dueño de la plataforma). Solo servidor.

export type PlatformTotals = {
  companies: number;
  companies_month: number;
  company_users: number;
  customers: number;
  customers_verified: number;
  customers_month: number;
  mandates_active: number;
  collected_total: number;
  collected_month: number;
  paid: number;
  closed: number;
};

export async function getPlatformTotals(): Promise<PlatformTotals> {
  const month = `${todayMx().slice(0, 7)}-01`;
  const { rows } = await query<PlatformTotals>(
    `SELECT
       (SELECT count(*) FROM companies)::int AS companies,
       (SELECT count(*) FROM companies WHERE created_at >= $1::date)::int AS companies_month,
       (SELECT count(*) FROM company_users)::int AS company_users,
       (SELECT count(*) FROM customers)::int AS customers,
       (SELECT count(*) FROM customers WHERE phone_verified_at IS NOT NULL)::int AS customers_verified,
       (SELECT count(*) FROM customers WHERE created_at >= $1::date)::int AS customers_month,
       (SELECT count(*) FROM mandates WHERE status = 'active')::int AS mandates_active,
       (SELECT coalesce(sum(amount), 0) FROM charges WHERE status = 'paid')::float AS collected_total,
       (SELECT coalesce(sum(amount), 0) FROM charges WHERE status = 'paid' AND paid_at >= $1::date)::float AS collected_month,
       (SELECT count(*) FROM charges WHERE status = 'paid')::int AS paid,
       (SELECT count(*) FROM charges WHERE status IN ('paid', 'failed', 'expired'))::int AS closed`,
    [month],
  );
  return rows[0];
}

export type CompanyOverview = {
  id: string;
  name: string;
  legal_name: string | null;
  rfc: string | null;
  created_at: Date;
  pey_codi_status: string | null;
  owner_email: string | null;
  users: number;
  plans: number;
  mandates_active: number;
  customers: number;
  collected_month: number;
  collected_total: number;
  last_login_at: Date | null;
};

export async function getCompaniesOverview(): Promise<CompanyOverview[]> {
  const month = `${todayMx().slice(0, 7)}-01`;
  const { rows } = await query<CompanyOverview>(
    `SELECT co.id, co.name, co.legal_name, co.rfc, co.created_at, co.pey_codi_status,
            (SELECT email FROM company_users WHERE company_id = co.id ORDER BY created_at LIMIT 1) AS owner_email,
            (SELECT count(*) FROM company_users WHERE company_id = co.id)::int AS users,
            (SELECT count(*) FROM plans WHERE company_id = co.id)::int AS plans,
            count(DISTINCT m.id) FILTER (WHERE m.status = 'active')::int AS mandates_active,
            count(DISTINCT m.customer_id)::int AS customers,
            coalesce(sum(ch.amount) FILTER (WHERE ch.status = 'paid' AND ch.paid_at >= $1::date), 0)::float AS collected_month,
            coalesce(sum(ch.amount) FILTER (WHERE ch.status = 'paid'), 0)::float AS collected_total,
            (SELECT max(last_login_at) FROM company_users WHERE company_id = co.id) AS last_login_at
       FROM companies co
       LEFT JOIN plans p ON p.company_id = co.id
       LEFT JOIN mandates m ON m.plan_id = p.id
       LEFT JOIN charges ch ON ch.mandate_id = m.id
      GROUP BY co.id
      ORDER BY collected_total DESC, co.created_at DESC`,
    [month],
  );
  return rows;
}

export type CompanyUserOverview = {
  id: string;
  name: string;
  email: string;
  company: string;
  created_at: Date;
  last_login_at: Date | null;
};

export async function getCompanyUsersOverview(limit = 200): Promise<CompanyUserOverview[]> {
  const { rows } = await query<CompanyUserOverview>(
    `SELECT u.id, u.name, u.email, co.name AS company, u.created_at, u.last_login_at
       FROM company_users u JOIN companies co ON co.id = u.company_id
      ORDER BY u.created_at DESC LIMIT $1`,
    [limit],
  );
  return rows;
}

export type CustomerOverview = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  verified: boolean;
  created_at: Date;
  mandates_active: number;
  mandates_total: number;
  companies: string | null;
  paid_total: number;
};

export async function getCustomersOverview(limit = 200): Promise<CustomerOverview[]> {
  const { rows } = await query<CustomerOverview>(
    `SELECT cu.id, cu.name, cu.phone, cu.email, cu.phone_verified_at IS NOT NULL AS verified, cu.created_at,
            count(DISTINCT m.id) FILTER (WHERE m.status = 'active')::int AS mandates_active,
            count(DISTINCT m.id)::int AS mandates_total,
            string_agg(DISTINCT co.name, ', ') AS companies,
            coalesce((SELECT sum(ch.amount) FROM charges ch JOIN mandates mm ON mm.id = ch.mandate_id
                       WHERE mm.customer_id = cu.id AND ch.status = 'paid'), 0)::float AS paid_total
       FROM customers cu
       LEFT JOIN mandates m ON m.customer_id = cu.id
       LEFT JOIN plans p ON p.id = m.plan_id
       LEFT JOIN companies co ON co.id = p.company_id
      GROUP BY cu.id
      ORDER BY cu.created_at DESC LIMIT $1`,
    [limit],
  );
  return rows;
}
