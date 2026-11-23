import { randomUUID } from "node:crypto";
import { createCodiPush, getTransaction, type CodiPushInput, type CodiPushResult } from "./pey";

// Capa delgada sobre Pey con un modo simulación para demos sin credenciales:
// sin PEY_API_KEY (o con PEY_MODE=mock) no se llama a Pey y el pago se autoriza
// desde el panel del cliente con el botón "Autorizar en mi banco (simulado)".

export function isMockMode(): boolean {
  return process.env.PEY_MODE === "mock" || !process.env.PEY_API_KEY;
}

/** Vigencia de cada solicitud de cobro. Pey exige al menos 360 s. */
export const REQUEST_EXPIRATION_SECONDS = Math.max(
  360,
  Number(process.env.CODI_EXPIRATION_SECONDS ?? 600),
);

export async function sendCodiRequest(input: CodiPushInput): Promise<CodiPushResult> {
  if (isMockMode()) {
    return { transactionId: `mock_${randomUUID()}`, codiId: "mock" };
  }
  return createCodiPush(input);
}

/** Devuelve la fecha de pago si la transacción ya se pagó; null si sigue pendiente. */
export async function checkPaid(transactionId: string): Promise<Date | null> {
  if (isMockMode() || transactionId.startsWith("mock_")) return null;
  const tx = await getTransaction(transactionId);
  if (tx.status !== "PAID") return null;
  return tx.datePaid ? new Date(tx.datePaid * 1000) : new Date();
}
