import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { query } from "./db";

// Sesiones y contraseñas. Solo servidor.
// - Cookie httpOnly con un token aleatorio; en la base se guarda solo su sha256.
// - Contraseñas con scrypt (N=16384) y sal por usuario.

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, keylen: number) => Promise<Buffer>;

const COOKIE = "domicodi_session";
const SESSION_DAYS = 30;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, saltHex, keyHex] = stored.split("$");
  if (algo !== "scrypt" || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, "hex");
  const key = await scrypt(password, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(key, expected);
}

function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

export type Session =
  | { role: "company"; companyUserId: string; companyId: string; userName: string; companyName: string }
  | { role: "customer"; customerId: string; userName: string; phone: string };

export async function createSession(
  who: { role: "company"; companyUserId: string } | { role: "customer"; customerId: string },
): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  await query(
    `INSERT INTO sessions (id, role, company_user_id, customer_id, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(days => $5))`,
    [
      sha256(token),
      who.role,
      who.role === "company" ? who.companyUserId : null,
      who.role === "customer" ? who.customerId : null,
      SESSION_DAYS,
    ],
  );
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export async function getSession(): Promise<Session | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const { rows } = await query<{
    role: "company" | "customer";
    company_user_id: string | null;
    company_id: string | null;
    user_name: string | null;
    company_name: string | null;
    customer_id: string | null;
    customer_name: string | null;
    phone: string | null;
  }>(
    `SELECT s.role, s.company_user_id, cu.company_id, cu.name AS user_name, co.name AS company_name,
            s.customer_id, c.name AS customer_name, c.phone
       FROM sessions s
       LEFT JOIN company_users cu ON cu.id = s.company_user_id
       LEFT JOIN companies co ON co.id = cu.company_id
       LEFT JOIN customers c ON c.id = s.customer_id
      WHERE s.id = $1 AND s.expires_at > now()`,
    [sha256(token)],
  );
  const r = rows[0];
  if (!r) return null;
  if (r.role === "company" && r.company_user_id && r.company_id) {
    return {
      role: "company",
      companyUserId: r.company_user_id,
      companyId: r.company_id,
      userName: r.user_name ?? "",
      companyName: r.company_name ?? "",
    };
  }
  if (r.role === "customer" && r.customer_id) {
    return { role: "customer", customerId: r.customer_id, userName: r.customer_name ?? "", phone: r.phone ?? "" };
  }
  return null;
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await query(`DELETE FROM sessions WHERE id = $1`, [sha256(token)]);
  jar.delete(COOKIE);
}

/** Para páginas y acciones de empresa: redirige al login si no hay sesión de empresa. */
export async function requireCompany(): Promise<Extract<Session, { role: "company" }>> {
  const s = await getSession();
  if (s?.role !== "company") redirect("/empresa/login");
  return s;
}

/** Para páginas y acciones del cliente: redirige al login si no hay sesión de cliente. */
export async function requireCustomer(): Promise<Extract<Session, { role: "customer" }>> {
  const s = await getSession();
  if (s?.role !== "customer") redirect("/cliente");
  return s;
}
