"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { z } from "zod";
import { getPool, query, withTransaction } from "@/lib/db";
import { flushNotifications, logEvent } from "@/lib/notify";
import { chargeNow, receiptMessage, runBillingTick, simulateAuthorization } from "@/lib/billing";
import { createSession, getSession, requireCompany, requireCustomer } from "@/lib/auth";
import { getPlan, getReceipt, isUuid } from "@/lib/data";
import {
  formatDate,
  formatHour,
  formatMoney,
  frequencyLabel,
  planFirstChargeDate,
  TERMS_VERSION,
  todayMx,
  validityLabel,
} from "@/lib/format";
import { CHANNEL_LABEL, OtpError, requestOtp, verifyOtp } from "@/lib/otp";
import { maskPhone, phoneSchema } from "@/lib/validation";
import { seedDemo } from "@/lib/seed";
import { buildReason, cancelMandate, recordHistory } from "@/lib/mandates";

// Cada acción verifica la sesión: las de empresa solo tocan datos de SU empresa y las del
// cliente solo SUS mandatos. Los ids que llegan del formulario nunca se usan sin esa verificación.

export type FormState = { error?: string; ok?: string } | undefined;

// ---------- Empresa ----------

/** Fecha opcional "YYYY-MM-DD" de un <input type="date">; vacío = sin límite. */
const optionalDate = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida").optional(),
);

function checkValidity(v: { validFrom?: string; validUntil?: string }, ctx: z.RefinementCtx) {
  if (v.validFrom && v.validUntil && v.validUntil < v.validFrom) {
    ctx.addIssue({ code: "custom", message: "La fecha de fin debe ser posterior a la de inicio", path: ["validUntil"] });
  }
  if (v.validUntil && v.validUntil < todayMx()) {
    ctx.addIssue({ code: "custom", message: "La fecha de fin ya pasó", path: ["validUntil"] });
  }
}

const planSchema = z
  .object({
    name: z.string().trim().min(2, "Ponle un nombre al plan").max(60),
    concept: z.string().trim().min(2, "Escribe el concepto que verá el cliente").max(40),
    amount: z.coerce.number().positive("El monto debe ser mayor a 0").max(1_000_000),
    frequency: z.enum(["weekly", "biweekly", "monthly"]),
    chargeDay: z.coerce.number().int().min(1).max(28),
    validFrom: optionalDate,
    validUntil: optionalDate,
  })
  .refine((p) => p.frequency === "monthly" || p.chargeDay <= 7, {
    message: "Elige un día de la semana",
    path: ["chargeDay"],
  })
  .superRefine(checkValidity);

const validitySchema = z.object({ validFrom: optionalDate, validUntil: optionalDate }).superRefine(checkValidity);

export async function createPlan(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requireCompany();
  const parsed = planSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const p = parsed.data;
  const { rows } = await query<{ id: string }>(
    `INSERT INTO plans (company_id, name, concept, amount, frequency, charge_day, valid_from, valid_until)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [session.companyId, p.name, p.concept, p.amount, p.frequency, p.chargeDay, p.validFrom ?? null, p.validUntil ?? null],
  );
  redirect(`/empresa/planes/${rows[0].id}`);
}

/** Cambia la vigencia de un plan. Si se acorta, las domiciliaciones terminan en la nueva fecha. */
export async function updatePlanValidityAction(planId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requireCompany();
  const plan = isUuid(planId) ? await getPlan(planId) : null;
  if (!plan || plan.company_id !== session.companyId) return { error: "No encontramos este plan." };
  const parsed = validitySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const next = { valid_from: parsed.data.validFrom ?? null, valid_until: parsed.data.validUntil ?? null };
  if (next.valid_from === plan.valid_from && next.valid_until === plan.valid_until) {
    return { ok: `Sin cambios: ${validityLabel(next)}.` };
  }
  await withTransaction(async (db) => {
    await db.query(`UPDATE plans SET valid_from = $2, valid_until = $3 WHERE id = $1`, [
      planId,
      next.valid_from,
      next.valid_until,
    ]);
    // Queda en el historial de cada domiciliación abierta del plan.
    await db.query(
      `INSERT INTO mandate_history (mandate_id, action, status, actor, detail)
       SELECT id, 'plan_changed', status, 'company', $2 FROM mandates
        WHERE plan_id = $1 AND status IN ('active', 'paused')`,
      [planId, `Vigencia: ${validityLabel(plan)} → ${validityLabel(next)}`],
    );
  });
  refresh();
  return { ok: `Vigencia guardada: ${validityLabel({ valid_from: parsed.data.validFrom ?? null, valid_until: parsed.data.validUntil ?? null })}.` };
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

/** La empresa reenvía al cliente la confirmación de que recibió su pago. */
export async function resendReceiptAction(chargeId: string): Promise<void> {
  const session = await requireCompany();
  const r = await getReceipt(chargeId);
  if (!r || r.company_id !== session.companyId) return;
  const { rows } = await query<{ mandate_id: string }>(`SELECT mandate_id FROM charges WHERE id = $1`, [chargeId]);
  await logEvent(getPool(), {
    mandateId: rows[0].mandate_id,
    chargeId,
    type: "receipt_resent",
    message: await receiptMessage(getPool(), chargeId),
  });
  await flushNotifications();
  refresh();
}

export type CancelState = { error?: string } | undefined;

/** La empresa cancela la domiciliación de uno de sus clientes. */
export async function cancelByCompanyAction(mandateId: string, _prev: CancelState, formData: FormData): Promise<CancelState> {
  const session = await requireCompany();
  if (!(await companyOwnsMandate(session.companyId, mandateId))) return { error: "No encontramos esta domiciliación." };
  const reason = buildReason("company", formData.get("reason"), formData.get("comment"));
  if (!reason) return { error: "Elige el motivo de la cancelación." };
  await cancelMandate(mandateId, "company", reason);
  refresh();
  return undefined;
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
  if (!planFirstChargeDate(plan)) return { error: "Este plan ya terminó su vigencia." };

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
      WHERE md.plan_id = $1 AND c.phone = $2 AND md.status IN ('active', 'paused')`,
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
  const firstDate = planFirstChargeDate(plan);
  if (!firstDate) return { error: "Este plan ya terminó su vigencia." };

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
     ON CONFLICT (plan_id, customer_id) WHERE status IN ('active', 'paused') DO NOTHING
     RETURNING id`,
    [
      plan.id,
      customerId,
      firstDate,
      ctx.preferredHour,
      ctx.reminderDays,
      TERMS_VERSION,
      ctx.ip,
      ctx.userAgent,
    ],
  );
  if (rows[0]) {
    await recordHistory(null, {
      mandateId: rows[0].id,
      action: "created",
      status: "active",
      actor: "customer",
      detail: `Alta con mandato digital firmado. Primer cobro: ${formatDate(firstDate)}`,
    });
    await logEvent(getPool(), {
      mandateId: rows[0].id,
      type: "mandate_accepted",
      message:
        `Autorizaste con código de verificación la domiciliación de ${plan.company_name} (${plan.name}). ` +
        `Recibirás una solicitud CoDi en cada fecha de cobro; ningún cargo se hace sin tu autorización.` +
        (plan.valid_until ? ` Los cobros terminan el ${formatDate(plan.valid_until)}.` : ""),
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

/** El cliente cancela su propia domiciliación. */
export async function cancelByCustomerAction(mandateId: string, _prev: CancelState, formData: FormData): Promise<CancelState> {
  const session = await requireCustomer();
  if (!(await customerOwnsMandate(session.customerId, mandateId))) return { error: "No encontramos esta domiciliación." };
  const reason = buildReason("customer", formData.get("reason"), formData.get("comment"));
  if (!reason) return { error: "Cuéntanos el motivo de la cancelación." };
  await cancelMandate(mandateId, "customer", reason);
  refresh();
  return undefined;
}

export async function setMandateStatusAction(mandateId: string, status: "active" | "paused"): Promise<void> {
  const session = await requireCustomer();
  if (!(await customerOwnsMandate(session.customerId, mandateId))) return;
  const messages = {
    active: "Reactivaste tus cobros programados.",
    paused: "Pausaste tus cobros programados. No recibirás solicitudes hasta que los reactives.",
  };
  const changed = await query(
    `UPDATE mandates SET status = $2 WHERE id = $1 AND status IN ('active', 'paused') AND status <> $2`,
    [mandateId, status],
  );
  if (!changed.rowCount) return refresh();
  await recordHistory(null, {
    mandateId,
    action: status === "paused" ? "paused" : "resumed",
    status,
    actor: "customer",
    detail: status === "paused" ? "Cobros detenidos por el cliente" : "Cobros reactivados por el cliente",
  });
  if (status === "paused") {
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
  const p = parsed.data;
  const { rows } = await query<{ preferred_hour: number; reminder_days_before: number; status: string }>(
    `UPDATE mandates m SET preferred_hour = $2, reminder_days_before = $3
       FROM mandates old WHERE old.id = m.id AND m.id = $1
     RETURNING old.preferred_hour, old.reminder_days_before, m.status`,
    [mandateId, p.preferredHour, p.reminderDays],
  );
  const old = rows[0];
  if (old) {
    const days = (n: number) => (n ? `${n} día(s) antes` : "sin recordatorio");
    const changes = [
      old.preferred_hour !== p.preferredHour && `hora ${formatHour(old.preferred_hour)} → ${formatHour(p.preferredHour)}`,
      old.reminder_days_before !== p.reminderDays &&
        `recordatorio ${days(old.reminder_days_before)} → ${days(p.reminderDays)}`,
    ].filter(Boolean);
    if (changes.length) {
      await recordHistory(null, {
        mandateId,
        action: "preferences",
        status: old.status,
        actor: "customer",
        detail: changes.join(" · "),
      });
    }
  }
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
