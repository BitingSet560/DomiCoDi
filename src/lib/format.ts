// Utilidades de fechas y formato. Sin dependencias de servidor: se pueden usar en cualquier lado.

export const TZ = "America/Mexico_City";
export const TERMS_VERSION = "2026-11-v1";

export type Frequency = "weekly" | "biweekly" | "monthly";

const WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

/** Fecha de hoy en la Ciudad de México, "YYYY-MM-DD". */
export function todayMx(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now);
}

function parseDate(s: string): Date {
  return new Date(`${s}T00:00:00Z`);
}

function toDateString(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Primera fecha de cobro (>= hoy) según la frecuencia y el día de cobro del plan. */
export function firstChargeDate(frequency: Frequency, chargeDay: number, today = todayMx()): string {
  const d = parseDate(today);
  if (frequency === "monthly") {
    if (d.getUTCDate() > chargeDay) d.setUTCMonth(d.getUTCMonth() + 1);
    d.setUTCDate(chargeDay);
    return toDateString(d);
  }
  const isoDow = ((d.getUTCDay() + 6) % 7) + 1;
  d.setUTCDate(d.getUTCDate() + ((chargeDay - isoDow + 7) % 7));
  return toDateString(d);
}

export function frequencyLabel(frequency: Frequency, chargeDay: number): string {
  switch (frequency) {
    case "weekly":
      return `Cada semana, los ${WEEKDAYS[chargeDay - 1]}`;
    case "biweekly":
      return `Cada 2 semanas, los ${WEEKDAYS[chargeDay - 1]}`;
    case "monthly":
      return `Cada mes, el día ${chargeDay}`;
  }
}

export function frequencyShort(frequency: Frequency): string {
  return { weekly: "semanal", biweekly: "quincenal", monthly: "mensual" }[frequency];
}

const money = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });
export function formatMoney(n: number): string {
  return money.format(n);
}

export function formatDate(s: string): string {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(parseDate(s));
}

export function formatDateTime(d: Date | string): string {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: TZ,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(d));
}

export function formatHour(h: number): string {
  return `${String(h).padStart(2, "0")}:00`;
}

export const CHARGE_STATUS: Record<string, { label: string; tone: string }> = {
  scheduled: { label: "Programado", tone: "bg-slate-100 text-slate-700" },
  requesting: { label: "Enviando", tone: "bg-sky-100 text-sky-800" },
  requested: { label: "Esperando autorización", tone: "bg-amber-100 text-amber-800" },
  paid: { label: "Pagado", tone: "bg-emerald-100 text-emerald-800" },
  failed: { label: "No autorizado", tone: "bg-rose-100 text-rose-800" },
  cancelled: { label: "Cancelado", tone: "bg-slate-100 text-slate-500" },
};

const CHANNEL_NAME: Record<string, string> = { whatsapp: "WhatsApp", sms: "SMS" };

/** Etiqueta del estado de envío de un aviso, o null si el evento no se notifica. */
export function notifyLabel(status: string | null, channel: string | null): { label: string; tone: string } | null {
  const ch = CHANNEL_NAME[channel ?? ""] ?? "";
  switch (status) {
    case "pending":
    case "sending":
      return { label: `Enviando ${ch}…`, tone: "bg-sky-100 text-sky-800" };
    case "sent":
      return { label: `${ch} enviado`, tone: "bg-emerald-100 text-emerald-800" };
    case "simulated":
      return { label: `${ch} (simulado)`, tone: "bg-slate-200 text-slate-700" };
    case "failed":
      return { label: `${ch} no enviado`, tone: "bg-rose-100 text-rose-800" };
    default:
      return null;
  }
}

export const MANDATE_STATUS: Record<string, { label: string; tone: string }> = {
  active: { label: "Activo", tone: "bg-emerald-100 text-emerald-800" },
  paused: { label: "En pausa", tone: "bg-amber-100 text-amber-800" },
  cancelled: { label: "Cancelado", tone: "bg-slate-100 text-slate-500" },
};
