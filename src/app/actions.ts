"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { z } from "zod";
import { getPool, query } from "@/lib/db";
import { flushNotifications, logEvent } from "@/lib/notify";
import { chargeNow, runBillingTick, simulateAuthorization } from "@/lib/billing";
import { createSession, getSession, requireCompany, requireCustomer } from "@/lib/auth";
import { getPlan, isUuid } from "@/lib/data";
import { firstChargeDate, formatMoney, frequencyLabel, TERMS_VERSION } from "@/lib/format";
import { CHANNEL_LABEL, OtpError, requestOtp, verifyOtp } from "@/lib/otp";
import { maskPhone, phoneSchema } from "@/lib/validation";
import { seedDemo } from "@/lib/seed";

// Cada acción verifica la sesión: las de empresa solo tocan datos de SU empresa y las del
// cliente solo SUS mandatos. Los ids que llegan del formulario nunca se usan sin esa verificación.

export type FormState = { error?: string } | undefined;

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
  const session = await requireCompany();
  const parsed = planSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const p = parsed.data;
  const { rows } = await query<{ id: string }>(
    `INSERT INTO plans (company_id, name, concept, amount, frequency, charge_day)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [session.companyId, p.name, p.concept, p.amount, p.frequency, p.chargeDay],
  );
  redirect(`/empresa/planes/${rows[0].id}`);
}

async function companyOwnsMandate(companyId: string, mandateId: string): Promise<boolean> {
  if (!isUuid(mandateId)) return false;
  const r = await query(
    `SELECT 1 FROM mandates m JOIN plans p ON p.id = m.plan_id WHERE m.id = $1 AND p.company_id = $2`,
    [mandateId, companyId],
  );
  return r.rowCount === 1;
}

export async function chargeNowAction(mandateId: string): Promise<void> {
  const session = await requireCompany();
  if (!(await companyOwnsMandate(session.companyId, mandateId))) return;
  await chargeNow(mandateId);
  refresh();
}

export async function runTickAction(): Promise<void> {
  await requireCompany();
  await runBillingTick();
  refresh();
}

export async function seedDemoAction(): Promise<void> {
  const session = await requireCompany();
  await seedDemo(session.companyId);
  refresh();
}

// ---------- Alta de domiciliación con OTP ----------

export type MandateState =
  | { error?: string; step?: "code"; otpId?: string; phoneHint?: string; sentVia?: string; simulatedCode?: string }
  | undefined;

type MandateContext = {
  planId: string;
  name: string;
  email: string | null;
  preferredHour: number;
  reminderDays: number;
  notifyChannel: "whatsapp" | "sms" | "none";
  ip: string | null;
  userAgent: string | null;
};

const mandateSchema = z.object({
  name: z.string().trim().min(3, "Escribe tu nombre completo").max(80),
  phone: phoneSchema,
  email: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().trim().toLowerCase().email("Escribe un correo válido").optional(),
  ),
  preferredHour: z.coerce.number().int().min(6).max(22),
  reminderDays: z.coerce.number().int().min(0).max(7),
  notifyChannel: z.enum(["whatsapp", "sms", "none"]),
  accept: z.literal("on", { error: "Debes aceptar el mandato digital para continuar" }),
});

/** Paso 1: valida el formulario y manda el OTP al celular para firmar la domiciliación. */
export async function startMandate(planId: string, _prev: MandateState, formData: FormData): Promise<MandateState> {
  const plan = await getPlan(planId);
  if (!plan || !plan.active) return { error: "Este plan ya no está disponible" };

  // Con sesión de cliente, el nombre y el celular salen de su cuenta (ya verificada).
  const session = await getSession();
  const raw = Object.fromEntries(formData);
  if (session?.role === "customer") {
    raw.name = session.userName;
    raw.phone = session.phone;
  }
  const parsed = mandateSchema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const m = parsed.data;

  const already = await query(
    `SELECT 1 FROM mandates md JOIN customers c ON c.id = md.customer_id
      WHERE md.plan_id = $1 AND c.phone = $2 AND md.status <> 'cancelled'`,
    [plan.id, m.phone],
  );
  if (already.rowCount) return { error: "Ese celular ya tiene una domiciliación activa para este plan." };

  const h = await headers();
  const context: MandateContext = {
    planId: plan.id,
    name: m.name,
    email: m.email ?? null,
    preferredHour: m.preferredHour,
    reminderDays: m.reminderDays,
    notifyChannel: m.notifyChannel,
    ip: h.get("x-forwarded-for")?.split(",")[0].trim() ?? null,
    userAgent: h.get("user-agent"),
  };

  try {
    const otp = await requestOtp(
      m.phone,
      "mandate",
      (code) =>
        `DomiCodi: tu codigo para autorizar la domiciliacion de ${plan.company_name} ` +
        `(${formatMoney(plan.amount)}, ${frequencyLabel(plan.frequency, plan.charge_day).toLowerCase()}) es ${code}. ` +
        `Vence en 5 min. Si no la pediste, ignora este mensaje.`,
      context,
    );
    return {
      step: "code",
      otpId: otp.otpId,
      phoneHint: maskPhone(m.phone),
      sentVia: CHANNEL_LABEL[otp.channel],
      simulatedCode: otp.simulatedCode,
    };
  } catch (error) {
    if (error instanceof OtpError) return { error: error.message };
    throw error;
  }
}

/** Paso 2: verifica el OTP, crea el mandato firmado y deja al cliente con sesión iniciada. */
export async function confirmMandate(planId: string, prev: MandateState, formData: FormData): Promise<MandateState> {
  const otpId = String(formData.get("otpId") ?? "");
  const code = String(formData.get("code") ?? "");
  if (!isUuid(otpId) || !code) return { ...prev, error: `Escribe el código que te llegó por ${prev?.sentVia ?? "mensaje"}` };

  let phone: string;
  let ctx: MandateContext;
  try {
    ({ phone, context: ctx } = await verifyOtp<MandateContext>(otpId, "mandate", code));
  } catch (error) {
    if (error instanceof OtpError) return { ...prev, error: error.message };
    throw error;
  }
  const plan = await getPlan(ctx.planId);
  if (!plan || plan.id !== planId) return { error: "Este plan ya no está disponible" };

  const { rows: cust } = await query<{ id: string }>(
    `INSERT INTO customers (name, phone, email, notify_channel, phone_verified_at) VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (phone) DO UPDATE
       SET notify_channel = EXCLUDED.notify_channel,
           email = coalesce(customers.email, EXCLUDED.email),
           phone_verified_at = coalesce(customers.phone_verified_at, now())
     RETURNING id`,
    [ctx.name, phone, ctx.email, ctx.notifyChannel],
  );
  const customerId = cust[0].id;

  const { rows } = await query<{ id: string }>(
    `INSERT INTO mandates (plan_id, customer_id, next_charge_date, preferred_hour, reminder_days_before,
                           terms_version, accepted_ip, accepted_user_agent, otp_verified_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
     ON CONFLICT (plan_id, customer_id) WHERE status <> 'cancelled' DO NOTHING
     RETURNING id`,
    [
      plan.id,
      customerId,
      firstChargeDate(plan.frequency, plan.charge_day),
      ctx.preferredHour,
      ctx.reminderDays,
      TERMS_VERSION,
      ctx.ip,
      ctx.userAgent,
    ],
  );
  if (rows[0]) {
    await logEvent(getPool(), {
      mandateId: rows[0].id,
      type: "mandate_accepted",
      message:
        `Autorizaste con código de verificación la domiciliación de ${plan.company_name} (${plan.name}). ` +
        `Recibirás una solicitud CoDi en cada fecha de cobro; ningún cargo se hace sin tu autorización.`,
    });
    await flushNotifications();
  }

  const session = await getSession();
  if (session?.role !== "customer" || session.customerId !== customerId) {
    await createSession({ role: "customer", customerId });
  }
  redirect("/cliente");
}

// ---------- Panel del cliente ----------

async function customerOwnsMandate(customerId: string, mandateId: string): Promise<boolean> {
  if (!isUuid(mandateId)) return false;
  const r = await query(`SELECT 1 FROM mandates WHERE id = $1 AND customer_id = $2`, [mandateId, customerId]);
  return r.rowCount === 1;
}

export async function payNowAction(mandateId: string): Promise<void> {
  const session = await requireCustomer();
  if (!(await customerOwnsMandate(session.customerId, mandateId))) return;
  await chargeNow(mandateId);
  refresh();
}

/** Simula que el cliente autoriza la solicitud en la app de su banco (solo cobros simulados). */
export async function authorizeAction(chargeId: string): Promise<void> {
  const session = await requireCustomer();
  if (!isUuid(chargeId)) return;
  const { rows } = await query<{ mandate_id: string }>(`SELECT mandate_id FROM charges WHERE id = $1`, [chargeId]);
  if (!rows[0] || !(await customerOwnsMandate(session.customerId, rows[0].mandate_id))) return;
  await simulateAuthorization(chargeId);
  refresh();
}

export async function setMandateStatusAction(mandateId: string, status: "active" | "paused" | "cancelled"): Promise<void> {
  const session = await requireCustomer();
  if (!(await customerOwnsMandate(session.customerId, mandateId))) return;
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
  await logEvent(getPool(), { mandateId, type: "mandate_status", message: messages[status] });
  refresh();
}

const prefsSchema = z.object({
  preferredHour: z.coerce.number().int().min(6).max(22),
  reminderDays: z.coerce.number().int().min(0).max(7),
});

export async function updatePreferencesAction(mandateId: string, formData: FormData) {
  const session = await requireCustomer();
  if (!(await customerOwnsMandate(session.customerId, mandateId))) return;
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

export async function updateChannelAction(formData: FormData) {
  const session = await requireCustomer();
  const parsed = channelSchema.safeParse(formData.get("notifyChannel"));
  if (!parsed.success) return;
  await query(`UPDATE customers SET notify_channel = $2 WHERE id = $1`, [session.customerId, parsed.data]);
  refresh();
}
