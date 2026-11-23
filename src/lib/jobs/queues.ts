// Nombres de las colas de pg-boss (letras, números, - _ . /).
export const QUEUES = {
  ping: "system-ping",
  /** Cada minuto: genera cobros, manda recordatorios, envía solicitudes CoDi y reintenta. */
  billingTick: "billing-tick",
} as const;
