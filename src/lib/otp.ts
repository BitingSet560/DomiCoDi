import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { query } from "./db";
import { hasProvider, sendDirectMessage, type Channel } from "./notify";

// Códigos de un solo uso (OTP) por WhatsApp o SMS para iniciar sesión y para firmar mandatos.
// - 6 dígitos, vigencia de 5 minutos, máximo 5 intentos por código.
// - Máximo 5 códigos por celular por hora y uno cada 30 segundos.
// - En la base solo se guarda un HMAC del código.

export type OtpPurpose = "login" | "mandate";

const TTL_MINUTES = 5;
const MAX_ATTEMPTS = 5;
const MAX_PER_HOUR = 5;
const COOLDOWN_SECONDS = 30;

export class OtpError extends Error {}

function secret(): string {
  return process.env.OTP_SECRET ?? process.env.DATABASE_URL ?? "domicodi-dev";
}

function hashCode(otpId: string, code: string): string {
  return createHmac("sha256", secret()).update(`${otpId}:${code}`).digest("hex");
}

/**
 * Canales para el código, en orden. Por defecto solo SMS (Twilio si hay credenciales).
 * OTP_CHANNEL=whatsapp usa WhatsApp; OTP_CHANNEL=sms,whatsapp usa WhatsApp solo si el SMS falla.
 */
function otpChannels(): Channel[] {
  const list = (process.env.OTP_CHANNEL ?? "sms")
    .split(",")
    .map((c) => c.trim().toLowerCase())
    .filter((c): c is Channel => c === "whatsapp" || c === "sms");
  return list.length ? [...new Set(list)] : ["sms"];
}

/** Mostrar el código en pantalla solo en desarrollo o con NOTIFY_MODE=mock, nunca en producción real. */
function canSimulate(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.NOTIFY_MODE === "mock";
}

export const CHANNEL_LABEL: Record<Channel, string> = { whatsapp: "WhatsApp", sms: "SMS" };

export type OtpRequest = {
  otpId: string;
  /** Por dónde se envió (o se simuló) el código. */
  channel: Channel;
  /** Solo cuando no hay proveedor configurado: el código para poder probar. */
  simulatedCode?: string;
};

/** Envía el código por el primer canal que funcione; si ninguno tiene proveedor, lo simula. */
async function deliver(phone: string, body: string): Promise<{ channel: Channel; simulated: boolean }> {
  const preferred = otpChannels();
  const live = preferred.filter(hasProvider);
  if (live.length === 0) {
    if (!canSimulate()) {
      console.error(`[otp] ${preferred.join("/")} sin proveedor configurado: no se puede enviar el código`);
      throw new Error("OTP channel not configured");
    }
    await sendDirectMessage(preferred[0], phone, body);
    return { channel: preferred[0], simulated: true };
  }
  let lastError: unknown;
  for (const channel of live) {
    try {
      await sendDirectMessage(channel, phone, body);
      return { channel, simulated: false };
    } catch (error) {
      lastError = error;
      console.error(`[otp] no se pudo enviar por ${channel}`, error instanceof Error ? error.message : error);
    }
  }
  throw lastError;
}

export async function requestOtp(
  phone: string,
  purpose: OtpPurpose,
  message: (code: string) => string,
  context: Record<string, unknown> = {},
): Promise<OtpRequest> {
  const { rows: recent } = await query<{ last_hour: number; last_seconds: number | null }>(
    `SELECT count(*)::int AS last_hour,
            extract(epoch FROM now() - max(created_at))::float AS last_seconds
       FROM otp_codes WHERE phone = $1 AND created_at > now() - interval '1 hour'`,
    [phone],
  );
  const r = recent[0];
  if (r.last_seconds !== null && r.last_seconds < COOLDOWN_SECONDS) {
    throw new OtpError(`Espera ${Math.ceil(COOLDOWN_SECONDS - r.last_seconds)} s para pedir otro código.`);
  }
  if (r.last_hour >= MAX_PER_HOUR) {
    throw new OtpError("Pediste demasiados códigos. Intenta de nuevo en una hora.");
  }

  // Un código nuevo invalida los anteriores del mismo celular y propósito.
  await query(
    `UPDATE otp_codes SET consumed_at = now() WHERE phone = $1 AND purpose = $2 AND consumed_at IS NULL`,
    [phone, purpose],
  );

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const { rows } = await query<{ id: string }>(
    `INSERT INTO otp_codes (phone, purpose, code_hash, context, expires_at)
     VALUES ($1, $2, 'pending', $3, now() + make_interval(mins => $4)) RETURNING id`,
    [phone, purpose, JSON.stringify(context), TTL_MINUTES],
  );
  const otpId = rows[0].id;
  await query(`UPDATE otp_codes SET code_hash = $2 WHERE id = $1`, [otpId, hashCode(otpId, code)]);

  try {
    const { channel, simulated } = await deliver(phone, message(code));
    return simulated ? { otpId, channel, simulatedCode: code } : { otpId, channel };
  } catch {
    await query(`UPDATE otp_codes SET consumed_at = now() WHERE id = $1`, [otpId]);
    throw new OtpError("No pudimos enviarte el código. Revisa tu número e intenta de nuevo.");
  }
}

/** Valida el código. Si es correcto lo consume y devuelve su contexto. */
export async function verifyOtp<T = Record<string, unknown>>(
  otpId: string,
  purpose: OtpPurpose,
  code: string,
): Promise<{ phone: string; context: T }> {
  const clean = code.replace(/\D/g, "");
  const { rows } = await query<{ phone: string; code_hash: string; context: T; attempts: number; expired: boolean }>(
    `UPDATE otp_codes SET attempts = attempts + 1
      WHERE id = $1 AND purpose = $2 AND consumed_at IS NULL
      RETURNING phone, code_hash, context, attempts, expires_at < now() AS expired`,
    [otpId, purpose],
  );
  const otp = rows[0];
  if (!otp) throw new OtpError("El código ya no es válido. Pide uno nuevo.");
  if (otp.expired) throw new OtpError("El código venció. Pide uno nuevo.");
  if (otp.attempts > MAX_ATTEMPTS) {
    await query(`UPDATE otp_codes SET consumed_at = now() WHERE id = $1`, [otpId]);
    throw new OtpError("Demasiados intentos. Pide un código nuevo.");
  }

  const expected = Buffer.from(otp.code_hash, "hex");
  const given = Buffer.from(hashCode(otpId, clean), "hex");
  if (clean.length !== 6 || expected.length !== given.length || !timingSafeEqual(expected, given)) {
    const left = MAX_ATTEMPTS - otp.attempts;
    throw new OtpError(left > 0 ? `Código incorrecto. Te quedan ${left} intento(s).` : "Código incorrecto.");
  }

  const consumed = await query(`UPDATE otp_codes SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL`, [otpId]);
  if (consumed.rowCount !== 1) throw new OtpError("El código ya se usó.");
  return { phone: otp.phone, context: otp.context };
}
