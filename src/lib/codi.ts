import { randomUUID } from "node:crypto";
import { createCodiPush, getTransaction, type CodiPushInput, type CodiPushResult } from "./pey";

// Capa delgada sobre Pey con modo simulación.
//
// Candado de seguridad: aunque exista PEY_API_KEY, solo se envían solicitudes CoDi REALES
// a los celulares listados en PEY_TEST_PHONES (separados por coma). El resto se simula y
// se autoriza con el botón "Autorizar en mi banco (simulado)". Así los clientes de ejemplo
// (con celulares inventados que pueden ser de personas reales) nunca reciben un cobro.
// Para producción: PEY_TEST_PHONES=* (todos los celulares van a Pey).

export function isMockMode(): boolean {
  return process.env.PEY_MODE === "mock" || !process.env.PEY_API_KEY;
}

function livePhones(): "all" | Set<string> {
  const raw = (process.env.PEY_TEST_PHONES ?? "").trim();
  if (raw === "*") return "all";
  return new Set(raw.split(",").map((p) => p.replace(/\D/g, "").slice(-10)).filter(Boolean));
}

/** ¿Este celular recibe cobros CoDi reales vía Pey? */
export function isLivePhone(phone: string): boolean {
  if (isMockMode()) return false;
  const live = livePhones();
  return live === "all" || live.has(phone);
}

/** Descripción corta del modo de cobro, para el banner de la app. */
export function paymentModeLabel(): { live: boolean; text: string } {
  if (isMockMode()) {
    return { live: false, text: "Modo simulación: las solicitudes CoDi no se envían a un banco real." };
  }
  const live = livePhones();
  if (live === "all") return { live: true, text: "Pey en vivo: las solicitudes CoDi son reales para todos los clientes." };
  if (live.size === 0) {
    return { live: false, text: "Pey configurado, pero sin PEY_TEST_PHONES: todos los cobros siguen simulados." };
  }
  return {
    live: true,
    text: `Pey en vivo solo para ${live.size} celular(es) de prueba; el resto de los cobros se simula.`,
  };
}

/** Vigencia de cada solicitud de cobro. Pey exige al menos 360 s. */
export const REQUEST_EXPIRATION_SECONDS = Math.max(
  360,
  Number(process.env.CODI_EXPIRATION_SECONDS ?? 600),
);

/**
 * ¿Se muestra el botón "Autorizar en mi banco (simulado)"? Solo en desarrollo;
 * en producción (Railway) se oculta, salvo con ALLOW_SIMULATED_AUTH=1.
 */
export function canSimulateAuthorization(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.ALLOW_SIMULATED_AUTH === "1";
}

export function isMockTransaction(transactionId: string | null | undefined): boolean {
  return !transactionId || transactionId.startsWith("mock_");
}

export async function sendCodiRequest(input: CodiPushInput): Promise<CodiPushResult> {
  if (!isLivePhone(input.phoneNumber)) {
    return { transactionId: `mock_${randomUUID()}`, codiId: "mock" };
  }
  return createCodiPush(input);
}

/** Devuelve la fecha de pago si la transacción ya se pagó; null si sigue pendiente. */
export async function checkPaid(transactionId: string): Promise<Date | null> {
  if (isMockMode() || isMockTransaction(transactionId)) return null;
  const tx = await getTransaction(transactionId);
  if (tx.status !== "PAID") return null;
  return tx.datePaid ? new Date(tx.datePaid * 1000) : new Date();
}
