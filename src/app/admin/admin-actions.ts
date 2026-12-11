"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { query } from "@/lib/db";
import { checkAdminSetupToken, createSession, hashPassword, verifyPassword } from "@/lib/auth";

export type AdminState = { error?: string } | undefined;

const registerSchema = z.object({
  setupToken: z.string().min(1, "Escribe el código de alta"),
  name: z.string().trim().min(3, "Escribe tu nombre").max(80),
  email: z.string().trim().toLowerCase().email("Escribe un correo válido"),
  password: z.string().min(10, "La contraseña debe tener al menos 10 caracteres").max(200),
});

/** Alta de superusuario: solo con el código secreto ADMIN_SETUP_TOKEN del servidor. */
export async function registerAdmin(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const parsed = registerSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  if (!checkAdminSetupToken(d.setupToken)) return { error: "El código de alta no es válido." };

  const { rows } = await query<{ id: string }>(
    `INSERT INTO platform_admins (name, email, password_hash, last_login_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (email) DO NOTHING RETURNING id`,
    [d.name, d.email, await hashPassword(d.password)],
  );
  if (!rows[0]) return { error: "Ese correo ya tiene una cuenta de superusuario. Inicia sesión." };
  await createSession({ role: "admin", adminId: rows[0].id });
  redirect("/admin");
}

export async function loginAdmin(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Escribe tu correo y tu contraseña" };
  const { rows } = await query<{ id: string; password_hash: string }>(
    `SELECT id, password_hash FROM platform_admins WHERE email = $1`,
    [email],
  );
  if (!rows[0] || !(await verifyPassword(password, rows[0].password_hash))) {
    return { error: "Correo o contraseña incorrectos" };
  }
  await query(`UPDATE platform_admins SET last_login_at = now() WHERE id = $1`, [rows[0].id]);
  await createSession({ role: "admin", adminId: rows[0].id });
  redirect("/admin");
}
