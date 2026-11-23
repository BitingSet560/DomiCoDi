"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { z } from "zod";
import { getPool, query } from "@/lib/db";
import { flushNotifications, logEvent } from "@/lib/notify";
import { chargeNow, runBillingTick, simulateAuthorization } from "@/lib/billing";
import { findCustomerByPhone, getOrCreateCompany, getPlan, isUuid } from "@/lib/data";
import { firstChargeDate, TERMS_VERSION } from "@/lib/format";
import { seedDemo } from "@/lib/seed";

// MVP de hackathon: no hay inicio de sesión. El panel de empresa es abierto y el del
// cliente se protege solo con su enlace (UUID). Antes de producción: autenticación real.

export type FormState = { error?: string } | undefined;

const phoneSchema = z
  .string()
  .transform((s) => s.replace(/\D/g, ""))
  .pipe(z.string().regex(/^[0-9]{10}$/, "El celular debe tener 10 dígitos"));

// ---------- Empresa ----------

const planSchema = z
  .object({
    name: z.string().trim().min(2, "Ponle un nombre al plan").max(60),
    concept: z.string().trim().min(2, "Escribe el concepto que verá el cliente").max(40),
    amount: z.coerce.number().positive("El monto debe ser mayor a 0").max(1_000_000),
    frequency: z.enum(["weekly", "biweekly", "monthly"]),
    chargeDay: z.coerce.number().int().min(1).max(28),
  })
  .refine((p) => p.frequency === "monthly" || p.chargeDay <= 7, {
    message: "Elige un día de la semana",
    path: ["chargeDay"],
  });

export async function createPlan(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = planSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const p = parsed.data;
  const company = await getOrCreateCompany();
  const { rows } = await query<{ id: string }>(
    `INSERT INTO plans (company_id, name, concept, amount, frequency, charge_day)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [company.id, p.name, p.concept, p.amount, p.frequency, p.chargeDay],
  );
  redirect(`/empresa/planes/${rows[0].id}`);
}

export async function chargeNowAction(mandateId: string): Promise<void> {
  if (!isUuid(mandateId)) return;
  await chargeNow(mandateId);
  refresh();
}

export async function runTickAction(): Promise<void> {
  await runBillingTick();
  refresh();
}

export async function seedDemoAction(): Promise<void> {
  await seedDemo();
  refresh();
}

// ---------- Alta del cliente (mandato digital) ----------

const mandateSchema = z.object({
  name: z.string().trim().min(3, "Escribe tu nombre completo").max(80),
  phone: phoneSchema,
  preferredHour: z.coerce.number().int().min(6).max(22),
  reminderDays: z.coerce.number().int().min(0).max(7),
  notifyChannel: z.enum(["whatsapp", "sms", "none"]),
  accept: z.literal("on", { error: "Debes aceptar el mandato digital para continuar" }),
});

export async function acceptMandate(planId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const plan = await getPlan(planId);
  if (!plan || !plan.active) return { error: "Este plan ya no está disponible" };

  const parsed = mandateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const m = parsed.data;

  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0].trim() ?? null;

  const { rows: cust } = await query<{ id: string }>(
    `INSERT INTO customers (name, phone, notify_channel) VALUES ($1, $2, $3)
     ON CONFLICT (phone) DO UPDATE SET name = EXCLUDED.name, notify_channel = EXCLUDED.notify_channel
     RETURNING id`,
    [m.name, m.phone, m.notifyChannel],
  );
  const customerId = cust[0].id;

  const { rows } = await query<{ id: string }>(
    `INSERT INTO mandates (plan_id, customer_id, next_charge_date, preferred_hour, reminder_days_before,
                           terms_version, accepted_ip, accepted_user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (plan_id, customer_id) WHERE status <> 'cancelled' DO NOTHING
     RETURNING id`,
    [
      plan.id,
      customerId,
      firstChargeDate(plan.frequency, plan.charge_day),
      m.preferredHour,
      m.reminderDays,
      TERMS_VERSION,
      ip,
      h.get("user-agent"),
    ],
  );
  if (rows[0]) {
    await logEvent(getPool(), {
      mandateId: rows[0].id,
      type: "mandate_accepted",
      message:
        `Aceptaste el mandato digital de ${plan.company_name} (${plan.name}). ` +
        `Recibirás una solicitud CoDi en cada fecha de cobro; ningún cargo se hace sin tu autorización.`,
    });
    await flushNotifications();
  }
  redirect(`/cliente/${customerId}`);
}

export async function findMyCommitments(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = phoneSchema.safeParse(formData.get("phone") ?? "");
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const customer = await findCustomerByPhone(parsed.data);
  if (!customer) return { error: "No encontramos compromisos con ese celular" };
  redirect(`/cliente/${customer.id}`);
}

// ---------- Panel del cliente ----------

async function assertOwner(customerId: string, mandateId: string): Promise<boolean> {
  if (!isUuid(customerId) || !isUuid(mandateId)) return false;
  const r = await query(`SELECT 1 FROM mandates WHERE id = $1 AND customer_id = $2`, [mandateId, customerId]);
  return r.rowCount === 1;
}

export async function payNowAction(customerId: string, mandateId: string): Promise<void> {
  if (!(await assertOwner(customerId, mandateId))) return;
  await chargeNow(mandateId);
  refresh();
}

/** Simula que el cliente autoriza la solicitud en la app de su banco. */
export async function authorizeAction(customerId: string, chargeId: string): Promise<void> {
  if (!isUuid(chargeId)) return;
  const { rows } = await query<{ mandate_id: string }>(`SELECT mandate_id FROM charges WHERE id = $1`, [chargeId]);
  if (!rows[0] || !(await assertOwner(customerId, rows[0].mandate_id))) return;
  await simulateAuthorization(chargeId);
  refresh();
}

export async function setMandateStatusAction(
  customerId: string,
  mandateId: string,
  status: "active" | "paused" | "cancelled",
): Promise<void> {
  if (!(await assertOwner(customerId, mandateId))) return;
  const messages = {
    active: "Reactivaste tus cobros programados.",
    paused: "Pausaste tus cobros programados. No recibirás solicitudes hasta que los reactives.",
    cancelled: "Cancelaste el mandato. No recibirás más solicitudes de cobro.",
  };
  await query(`UPDATE mandates SET status = $2 WHERE id = $1 AND status <> 'cancelled'`, [mandateId, status]);
  if (status !== "active") {
    await query(
      `UPDATE charges SET status = 'cancelled', next_attempt_at = NULL
        WHERE mandate_id = $1 AND status = 'scheduled'`,
      [mandateId],
    );
  }
  await query(`INSERT INTO events (mandate_id, type, message) VALUES ($1, 'mandate_status', $2)`, [
    mandateId,
    messages[status],
  ]);
  refresh();
}

const prefsSchema = z.object({
  preferredHour: z.coerce.number().int().min(6).max(22),
  reminderDays: z.coerce.number().int().min(0).max(7),
});

export async function updatePreferencesAction(customerId: string, mandateId: string, formData: FormData) {
  if (!(await assertOwner(customerId, mandateId))) return;
  const parsed = prefsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return;
  await query(`UPDATE mandates SET preferred_hour = $2, reminder_days_before = $3 WHERE id = $1`, [
    mandateId,
    parsed.data.preferredHour,
    parsed.data.reminderDays,
  ]);
  refresh();
}

const channelSchema = z.enum(["whatsapp", "sms", "none"]);

export async function updateChannelAction(customerId: string, formData: FormData) {
  if (!isUuid(customerId)) return;
  const parsed = channelSchema.safeParse(formData.get("notifyChannel"));
  if (!parsed.success) return;
  await query(`UPDATE customers SET notify_channel = $2 WHERE id = $1`, [customerId, parsed.data]);
  refresh();
}
