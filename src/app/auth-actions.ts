"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { z } from "zod";
import { query, withTransaction } from "@/lib/db";
import { createSession, destroySession, hashPassword, requireCompany, verifyPassword } from "@/lib/auth";
import { CHANNEL_LABEL, OtpError, requestOtp, verifyOtp } from "@/lib/otp";
import { registerPayoutAccount } from "@/lib/payout";
import { clabeSchema, maskPhone, phoneSchema, rfcSchema } from "@/lib/validation";

export type AuthState =
  | {
      error?: string;
      ok?: string;
      step?: "code";
      otpId?: string;
      phone?: string;
      phoneHint?: string;
      isNew?: boolean;
      sentVia?: string;
      simulatedCode?: string;
    }
  | undefined;

const emailSchema = z.string().trim().toLowerCase().email("Escribe un correo válido");
const passwordSchema = z.string().min(8, "La contraseña debe tener al menos 8 caracteres").max(200);
const optional = (s: z.ZodType<string>) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), s.optional());

// ---------- Empresa ----------

const companySchema = z.object({
  companyName: z.string().trim().min(2, "Escribe el nombre comercial").max(80),
  legalName: z.string().trim().min(2, "Escribe la razón social").max(160),
  rfc: rfcSchema,
  clabe: clabeSchema,
  userName: z.string().trim().min(3, "Escribe tu nombre").max(80),
  email: emailSchema,
  password: passwordSchema,
});

export async function registerCompany(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = companySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;

  const exists = await query(`SELECT 1 FROM company_users WHERE email = $1`, [d.email]);
  if (exists.rowCount) return { error: "Ya existe una cuenta con ese correo. Inicia sesión." };

  const passwordHash = await hashPassword(d.password);
  const ids = await withTransaction(async (db) => {
    const co = await db.query<{ id: string }>(
      `INSERT INTO companies (name, legal_name, rfc, clabe) VALUES ($1, $2, $3, $4) RETURNING id`,
      [d.companyName, d.legalName, d.rfc, d.clabe],
    );
    const u = await db.query<{ id: string }>(
      `INSERT INTO company_users (company_id, name, email, password_hash) VALUES ($1, $2, $3, $4) RETURNING id`,
      [co.rows[0].id, d.userName, d.email, passwordHash],
    );
    return { userId: u.rows[0].id, companyId: co.rows[0].id };
  });
  // Da de alta la CLABE en Pey para que los cobros caigan directo en ella.
  await registerPayoutAccount(ids.companyId);
  await createSession({ role: "company", companyUserId: ids.userId });
  redirect("/empresa");
}

export async function loginCompany(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = emailSchema.safeParse(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  if (!email.success || !password) return { error: "Escribe tu correo y tu contraseña" };

  const { rows } = await query<{ id: string; password_hash: string }>(
    `SELECT id, password_hash FROM company_users WHERE email = $1`,
    [email.data],
  );
  // Mismo mensaje si no existe el correo o si la contraseña es incorrecta.
  if (!rows[0] || !(await verifyPassword(password, rows[0].password_hash))) {
    return { error: "Correo o contraseña incorrectos" };
  }
  await query(`UPDATE company_users SET last_login_at = now() WHERE id = $1`, [rows[0].id]);
  await createSession({ role: "company", companyUserId: rows[0].id });
  redirect("/empresa");
}

const payoutSchema = z.object({
  companyName: z.string().trim().min(2, "Escribe el nombre comercial").max(80),
  legalName: z.string().trim().min(2, "Escribe la razón social").max(160),
  rfc: rfcSchema,
  clabe: clabeSchema,
});

export async function updateCompanyAccount(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const session = await requireCompany();
  const parsed = payoutSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  await query(
    `UPDATE companies SET name = $2, legal_name = $3, rfc = $4, clabe = $5 WHERE id = $1`,
    [session.companyId, d.companyName, d.legalName, d.rfc, d.clabe],
  );
  // Si la CLABE cambió, se registra la nueva en Pey.
  await registerPayoutAccount(session.companyId);
  refresh();
  return { ok: "Datos guardados" };
}

export async function logout(): Promise<void> {
  await destroySession();
  redirect("/");
}

// ---------- Cliente: celular + OTP ----------

export async function requestCustomerLogin(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const phone = phoneSchema.safeParse(formData.get("phone") ?? "");
  if (!phone.success) return { error: phone.error.issues[0].message };

  const { rows } = await query(`SELECT 1 FROM customers WHERE phone = $1`, [phone.data]);
  try {
    const otp = await requestOtp(
      phone.data,
      "login",
      (code) => `DomiCodi: tu codigo para entrar es ${code}. Vence en 5 minutos. No lo compartas con nadie.`,
    );
    return {
      step: "code",
      otpId: otp.otpId,
      phone: phone.data,
      phoneHint: maskPhone(phone.data),
      isNew: rows.length === 0,
      sentVia: CHANNEL_LABEL[otp.channel],
      simulatedCode: otp.simulatedCode,
    };
  } catch (error) {
    if (error instanceof OtpError) return { error: error.message };
    throw error;
  }
}

const verifyLoginSchema = z.object({
  otpId: z.string().uuid(),
  code: z.string().min(1, "Escribe el código"),
  name: optional(z.string().trim().min(3, "Escribe tu nombre completo").max(80)),
  email: optional(emailSchema),
});

export async function verifyCustomerLogin(prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = verifyLoginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ...prev, error: parsed.error.issues[0].message };
  const d = parsed.data;
  // Se valida antes de consumir el código, para no obligar a pedir otro.
  if (formData.get("isNew") === "1" && !d.name) return { ...prev, error: "Escribe tu nombre para crear tu cuenta" };

  let phone: string;
  try {
    ({ phone } = await verifyOtp(d.otpId, "login", d.code));
  } catch (error) {
    if (error instanceof OtpError) return { ...prev, error: error.message };
    throw error;
  }

  const existing = await query<{ id: string }>(
    `UPDATE customers SET phone_verified_at = coalesce(phone_verified_at, now()) WHERE phone = $1 RETURNING id`,
    [phone],
  );
  let customerId = existing.rows[0]?.id;
  if (!customerId) {
    if (!d.name) return { ...prev, error: "Escribe tu nombre para crear tu cuenta" };
    const created = await query<{ id: string }>(
      `INSERT INTO customers (name, phone, email, phone_verified_at) VALUES ($1, $2, $3, now()) RETURNING id`,
      [d.name, phone, d.email ?? null],
    );
    customerId = created.rows[0].id;
  }
  await createSession({ role: "customer", customerId });
  redirect("/cliente");
}
