import type { PoolClient } from "pg";
import { query } from "./db";
import { configuredPublicUrl } from "./public-url";

// Eventos + avisos por WhatsApp (Infobip o Twilio) y SMS (Infobip o Twilio).
//
// Cada evento importante (recordatorio, solicitud CoDi enviada, pago, reintento) se guarda
// en `events` con notify_status = 'pending'. `flushNotifications()` los envía después de
// confirmar la transacción, así un fallo de Twilio nunca rompe la cobranza. Lo llaman el
// tick de cada minuto y las acciones del usuario (para que el aviso llegue al instante).
//
// Si el canal no tiene proveedor configurado (o NOTIFY_MODE=mock) corre en simulación: no
// envía nada y marca el aviso como "simulated" (se ve en el panel del cliente).

export type Channel = "whatsapp" | "sms";

/** Tipos de evento que generan un mensaje al cliente. */
const NOTIFY_TYPES = new Set([
  "mandate_accepted",
  "mandate_cancelled",
  "mandate_completed",
  "reminder",
  "push_sent",
  "charge_expired",
  "charge_failed",
  "paid",
  "receipt_resent",
]);

type Db = Pick<PoolClient, "query">;

export async function logEvent(
  db: Db,
  e: { mandateId: string; chargeId?: string | null; type: string; message: string; refDate?: string },
): Promise<void> {
  await db.query(
    `INSERT INTO events (mandate_id, charge_id, type, message, ref_date, notify_status)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [e.mandateId, e.chargeId ?? null, e.type, e.message, e.refDate ?? null, NOTIFY_TYPES.has(e.type) ? "pending" : null],
  );
}

type Sender = (channel: Channel, phone: string, body: string) => Promise<string>;

/**
 * Proveedor para cada canal, o null si se simula.
 * - WhatsApp: WHATSAPP_PROVIDER=infobip | twilio. Si no se indica, Infobip cuando hay INFOBIP_WHATSAPP_FROM.
 * - SMS: SMS_PROVIDER=infobip | twilio. Si no se indica, Twilio cuando hay sus credenciales; si no, Infobip.
 */
function senderFor(channel: Channel): Sender | null {
  if (process.env.NOTIFY_MODE === "mock") return null;
  const twilioReady = Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN);
  const infobipReady = Boolean(process.env.INFOBIP_API_KEY && process.env.INFOBIP_BASE_URL);

  if (channel === "whatsapp") {
    const provider = process.env.WHATSAPP_PROVIDER ?? (process.env.INFOBIP_WHATSAPP_FROM ? "infobip" : "twilio");
    if (provider === "infobip") return infobipReady && process.env.INFOBIP_WHATSAPP_FROM ? sendInfobipWhatsApp : null;
    return twilioReady ? sendTwilio : null;
  }

  const provider = process.env.SMS_PROVIDER ?? (twilioReady ? "twilio" : "infobip");
  if (provider === "infobip") return infobipReady ? sendInfobip : null;
  return twilioReady ? sendTwilio : null;
}

/** Celular mexicano de 10 dígitos a E.164. */
function toE164(phone: string): string {
  return `+52${phone}`;
}

class NotifyError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

async function sendTwilio(channel: Channel, phone: string, body: string): Promise<string> {
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const token = process.env.TWILIO_AUTH_TOKEN!;
  const from = channel === "whatsapp" ? process.env.TWILIO_WHATSAPP_FROM : process.env.TWILIO_SMS_FROM;
  if (!from) {
    throw new NotifyError(
      `Falta ${channel === "whatsapp" ? "TWILIO_WHATSAPP_FROM" : "TWILIO_SMS_FROM"} en .env.local`,
      false,
    );
  }
  const to = toE164(phone);
  const params = new URLSearchParams({
    To: channel === "whatsapp" ? `whatsapp:${to}` : to,
    From: channel === "whatsapp" && !from.startsWith("whatsapp:") ? `whatsapp:${from}` : from,
    Body: body,
  });

  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params,
    cache: "no-store",
  });
  const data = (await res.json().catch(() => null)) as { sid?: string; message?: string; code?: number } | null;
  if (!res.ok) {
    const message = `Twilio ${res.status}${data?.code ? ` (${data.code})` : ""}: ${data?.message ?? res.statusText}`;
    throw new NotifyError(message, res.status >= 500 || res.status === 429);
  }
  return data?.sid ?? "";
}

/**
 * SMS vía Infobip (API SMS v2, /sms/2/text/advanced).
 * Con cuenta de prueba solo llega a los números verificados y usa el remitente de prueba.
 */
function infobipBase(): string {
  return process.env.INFOBIP_BASE_URL!.trim().replace(/^https?:\/\//, "").replace(/\/$/, "");
}

type InfobipStatus = { groupName?: string; name?: string; description?: string };
type InfobipResponse = {
  messageId?: string;
  status?: InfobipStatus;
  messages?: { messageId?: string; status?: InfobipStatus }[];
  requestError?: { serviceException?: { messageId?: string; text?: string } };
};

/** POST a Infobip; lanza NotifyError si la petición falla o si el mensaje viene rechazado. */
async function infobipPost(path: string, payload: unknown, label: string): Promise<string> {
  const res = await fetch(`https://${infobipBase()}${path}`, {
    method: "POST",
    headers: {
      Authorization: `App ${process.env.INFOBIP_API_KEY}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => null)) as InfobipResponse | null;
  if (!res.ok) {
    const detail = data?.requestError?.serviceException?.text ?? res.statusText;
    throw new NotifyError(`Infobip ${label} ${res.status}: ${detail}`, res.status >= 500 || res.status === 429);
  }
  // Infobip responde 200 aunque rechace el destino (p. ej. número no verificado en la prueba).
  const m = data?.messages?.[0] ?? data ?? undefined;
  if (m?.status?.groupName === "REJECTED") {
    throw new NotifyError(`Infobip ${label} rechazó el mensaje: ${m.status.name} - ${m.status.description ?? ""}`.trim(), false);
  }
  return m?.messageId ?? "";
}

/**
 * WhatsApp vía Infobip.
 * - Con INFOBIP_WHATSAPP_TEMPLATE manda esa plantilla aprobada, con el aviso como {{1}}.
 *   Es lo que permite escribirle a alguien que no te ha escrito en las últimas 24 h.
 * - Sin plantilla manda texto libre, que WhatsApp solo entrega si el cliente le escribió
 *   al número remitente en las últimas 24 horas (la "ventana de servicio").
 */
async function sendInfobipWhatsApp(_channel: Channel, phone: string, body: string): Promise<string> {
  const from = process.env.INFOBIP_WHATSAPP_FROM!.replace(/\D/g, "");
  const to = `52${phone}`;
  const template = process.env.INFOBIP_WHATSAPP_TEMPLATE;
  if (template) {
    // Los parámetros de plantilla no admiten saltos de línea ni muchos espacios seguidos.
    const placeholder = body.replace(/\s*\n+\s*/g, " · ").replace(/\s{2,}/g, " ").slice(0, 1000);
    return infobipPost(
      "/whatsapp/1/message/template",
      {
        messages: [
          {
            from,
            to,
            content: {
              templateName: template,
              templateData: { body: { placeholders: [placeholder] } },
              language: process.env.INFOBIP_WHATSAPP_LANGUAGE ?? "es_MX",
            },
          },
        ],
      },
      "WhatsApp",
    );
  }
  return infobipPost("/whatsapp/1/message/text", { from, to, content: { text: body } }, "WhatsApp");
}

async function sendInfobip(_channel: Channel, phone: string, body: string): Promise<string> {
  const message: Record<string, unknown> = {
    destinations: [{ to: `52${phone}` }],
    text: toGsm(body),
  };
  if (process.env.INFOBIP_SENDER) message.from = process.env.INFOBIP_SENDER;
  return infobipPost("/sms/2/text/advanced", { messages: [message] }, "SMS");
}

/**
 * Quita acentos (menos la ñ) y símbolos fuera de GSM-7: así cada SMS rinde 160 caracteres
 * en lugar de 70 y gasta menos créditos.
 */
function toGsm(text: string): string {
  return text
    .replace(/ñ/g, "\u0000").replace(/Ñ/g, "\u0001")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/\u0000/g, "ñ").replace(/\u0001/g, "Ñ")
    .replace(/·/g, "-")
    .replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
}

/** true si el canal tiene proveedor real configurado (no se simula). */
export function hasProvider(channel: Channel): boolean {
  return senderFor(channel) !== null;
}

/**
 * Envía un mensaje inmediato (p. ej. un OTP) sin pasar por la cola de eventos.
 * Devuelve simulated = true si el canal no tiene proveedor configurado.
 */
export async function sendDirectMessage(channel: Channel, phone: string, body: string): Promise<{ simulated: boolean }> {
  const send = senderFor(channel);
  if (!send) {
    console.log(`[notify] (simulado) ${channel} a ${phone}: ${body.replace(/\n/g, " | ")}`);
    return { simulated: true };
  }
  await send(channel, phone, body);
  return { simulated: false };
}

function buildBody(company: string, message: string): string {
  const base = configuredPublicUrl();
  const link = base ? `\n\nTus compromisos: ${base}/cliente` : "";
  return `DomiCodi · ${company}\n${message}${link}`;
}

const MAX_NOTIFY_ATTEMPTS = 3;

/** Envía los avisos pendientes. Seguro de llamar en paralelo (reclama filas con SKIP LOCKED). */
export async function flushNotifications(limit = 20): Promise<number> {
  const { rows } = await query<{
    id: string;
    message: string;
    customer_id: string;
    phone: string;
    channel: "whatsapp" | "sms" | "none";
    company: string;
  }>(
    `UPDATE events e SET notify_status = 'sending', notify_attempts = e.notify_attempts + 1
       FROM mandates m, customers cu, plans p, companies co
      WHERE e.id IN (SELECT id FROM events
                      WHERE notify_status = 'pending'
                         OR (notify_status = 'sending' AND notified_at IS NULL
                             AND created_at < now() - interval '10 minutes' AND notify_attempts < $2)
                      ORDER BY created_at LIMIT $1 FOR UPDATE SKIP LOCKED)
        AND m.id = e.mandate_id AND cu.id = m.customer_id AND p.id = m.plan_id AND co.id = p.company_id
      RETURNING e.id, e.message, cu.id AS customer_id, cu.phone, cu.notify_channel AS channel, co.name AS company`,
    [limit, MAX_NOTIFY_ATTEMPTS],
  );

  for (const ev of rows) {
    if (ev.channel === "none") {
      await query(`UPDATE events SET notify_status = 'skipped', notify_channel = 'none' WHERE id = $1`, [ev.id]);
      continue;
    }
    const body = buildBody(ev.company, ev.message);
    const send = senderFor(ev.channel);
    if (!send) {
      console.log(`[notify] (simulado) ${ev.channel} a ${ev.phone}: ${body.replace(/\n/g, " | ")}`);
      await query(
        `UPDATE events SET notify_status = 'simulated', notify_channel = $2, notified_at = now() WHERE id = $1`,
        [ev.id, ev.channel],
      );
      continue;
    }
    try {
      const providerId = await send(ev.channel, ev.phone, body);
      await query(
        `UPDATE events SET notify_status = 'sent', notify_channel = $2, provider_message_id = $3,
                           notified_at = now(), notify_error = NULL
          WHERE id = $1`,
        [ev.id, ev.channel, providerId],
      );
    } catch (error) {
      const retryable = error instanceof NotifyError ? error.retryable : true;
      const message = error instanceof Error ? error.message : String(error);
      console.error("[notify] no se pudo enviar", ev.id, message);
      await query(
        `UPDATE events
            SET notify_status = CASE WHEN $3 AND notify_attempts < $4 THEN 'pending' ELSE 'failed' END,
                notify_channel = $2, notify_error = $5
          WHERE id = $1`,
        [ev.id, ev.channel, retryable, MAX_NOTIFY_ATTEMPTS, message],
      );
    }
  }
  return rows.length;
}
